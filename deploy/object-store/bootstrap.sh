#!/bin/bash
# Single-container Ceph RGW fixture for dev/CI/delivery-test (BRIEF-OS1 Part A/B,
# durability revised in round-trip 2 for C6).
#
# quay.io/ceph/ceph does not ship a one-container "demo" entrypoint the way
# quay.io/ceph/demo used to (that image is banned: single-platform manifest,
# fails C1). This script bootstraps the minimum a single RGW needs — one mon,
# one mgr, one OSD — inside the *same* unmodified image, with no privileged
# flag, no host device and no host networking (C2).
#
# OBJECT_STORE_OSD_BACKEND selects the OSD backend:
#   bluestore (default) — a regular file inside $DATA_DIR acts as the OSD's
#     block device (`bluestore block create = true`, no loop mount, no
#     privilege — the same technique Ceph's own vstart.sh dev clusters use).
#     $DATA_DIR is the Compose named volume `object-store-data`, so the mon
#     store, OSD data, every keyring and the RGW user all survive `restart`,
#     `stop`/`start` and `down`/`up -d` (BRIEF-OS1 round-trip 2, C6). This
#     script detects the persisted fsid/osd-id on a second start and skips
#     mkfs, user creation and key creation, starting only the daemons.
#   memstore — in-process RAM, no block device at all. Kubernetes and CI set
#     this explicitly: their $DATA_DIR is never a persistent volume, a pod or
#     job container is created fresh every run, and re-proving durability
#     there is unnecessary (C6 is Compose-only, by the same brief).
set -euo pipefail

OBJECT_STORE_ACCESS_KEY="${OBJECT_STORE_ACCESS_KEY:-tide-object-store}"
OBJECT_STORE_SECRET_KEY="${OBJECT_STORE_SECRET_KEY:-tide_object_store_password}"
OBJECT_STORE_OSD_BACKEND="${OBJECT_STORE_OSD_BACKEND:-bluestore}"
# Fixed, not env-driven: Kubernetes injects a same-named `OBJECT_STORE_PORT`
# service-link variable into every pod in the namespace once a Service named
# `object-store` exists (`tcp://<cluster-ip>:9000`) — that shadowed a prior
# `${OBJECT_STORE_PORT:-9000}` default here and made RGW fail to parse its own
# frontend port. The port is 9000 on every surface (AGENTS.md/BRIEF-OS1: "keep
# the host port 127.0.0.1:9000"), so there is nothing to make configurable.
OBJECT_STORE_PORT=9000

# Everything durable lives under one directory so a single Compose volume
# mounted here covers the mon store, OSD data, every keyring and the RGW user.
DATA_DIR=/var/lib/ceph
CONF=/etc/ceph/ceph.conf
FSID_FILE="$DATA_DIR/tide-fsid"
OSD_ID_FILE="$DATA_DIR/tide-osd-id"
ADMIN_KEYRING="$DATA_DIR/ceph.client.admin.keyring"

mkdir -p /etc/ceph /var/run/ceph "$DATA_DIR/mon/ceph-a" "$DATA_DIR/mgr/ceph-a" \
  "$DATA_DIR/bootstrap-osd" "$DATA_DIR/radosgw/ceph-rgw.a"

if [ -f "$FSID_FILE" ]; then
  FSID=$(cat "$FSID_FILE")
  FRESH=0
  echo "[object-store] existing cluster found (fsid=$FSID) — skipping mkfs, starting daemons"
else
  FSID=$(cat /proc/sys/kernel/random/uuid)
  FRESH=1
  echo "[object-store] no existing cluster — bootstrapping fsid=$FSID"
fi

{
  echo '[global]'
  echo "fsid = $FSID"
  echo 'mon host = 127.0.0.1'
  echo 'mon initial members = a'
  echo 'public network = 127.0.0.1/32'
  echo 'cluster network = 127.0.0.1/32'
  echo 'auth cluster required = cephx'
  echo 'auth service required = cephx'
  echo 'auth client required = cephx'
  echo 'osd pool default size = 1'
  echo 'osd pool default min size = 1'
  echo 'osd crush chooseleaf type = 0'
  echo 'mon allow pool delete = true'
  if [ "$OBJECT_STORE_OSD_BACKEND" = 'memstore' ]; then
    echo 'osd objectstore = memstore'
    echo 'memstore device bytes = 536870912'
  else
    echo 'osd objectstore = bluestore'
    echo 'bluestore block size = 10737418240'
    echo 'bluestore block create = true'
    echo 'bluestore fsck on mount = false'
  fi
  echo "rgw frontends = beast port=${OBJECT_STORE_PORT}"
} > "$CONF"

if [ "$FRESH" = 1 ]; then
  echo "$FSID" > "$FSID_FILE"

  ceph-authtool --create-keyring "$ADMIN_KEYRING" --gen-key -n client.admin \
    --cap mon 'allow *' --cap osd 'allow *' --cap mds 'allow *' --cap mgr 'allow *'
  ceph-authtool --create-keyring "$DATA_DIR/bootstrap-osd/ceph.keyring" --gen-key -n client.bootstrap-osd \
    --cap mon 'profile bootstrap-osd'
  ceph-authtool --create-keyring /tmp/ceph.mon.keyring --gen-key -n mon. --cap mon 'allow *'
  ceph-authtool /tmp/ceph.mon.keyring --import-keyring "$ADMIN_KEYRING"
  ceph-authtool /tmp/ceph.mon.keyring --import-keyring "$DATA_DIR/bootstrap-osd/ceph.keyring"

  monmaptool --create --add a 127.0.0.1 --fsid "$FSID" /tmp/monmap >/dev/null

  ceph-mon --mkfs -i a --monmap /tmp/monmap --keyring /tmp/ceph.mon.keyring --mon-data "$DATA_DIR/mon/ceph-a"
  cp "$ADMIN_KEYRING" "$DATA_DIR/mon/ceph-a/keyring"
fi

cp "$ADMIN_KEYRING" /etc/ceph/ceph.client.admin.keyring
ceph-mon -i a --mon-data "$DATA_DIR/mon/ceph-a" -c "$CONF"

echo "[object-store] waiting for mon quorum"
for attempt in $(seq 1 60); do
  ceph -s >/dev/null 2>&1 && break
  if [ "$attempt" = 60 ]; then
    echo "[object-store] FAILED: no mon quorum after 60 s" >&2
    ceph -s >&2 || true
    exit 1
  fi
  sleep 1
done

ceph auth get-or-create mgr.a mon 'allow profile mgr' osd 'allow *' mds 'allow *' \
  -o "$DATA_DIR/mgr/ceph-a/keyring"
ceph-mgr -i a -c "$CONF"

if [ "$FRESH" = 1 ]; then
  OSD_ID=$(ceph osd create)
  echo "$OSD_ID" > "$OSD_ID_FILE"
  OSD_DATA="$DATA_DIR/osd/ceph-$OSD_ID"
  mkdir -p "$OSD_DATA"
  ceph-authtool --create-keyring "$OSD_DATA/keyring" --gen-key -n "osd.$OSD_ID"
  ceph auth add "osd.$OSD_ID" osd 'allow *' mon 'allow rwx' -i "$OSD_DATA/keyring"
  ceph-osd -i "$OSD_ID" --mkfs -c "$CONF" --osd-data "$OSD_DATA"
else
  OSD_ID=$(cat "$OSD_ID_FILE")
  OSD_DATA="$DATA_DIR/osd/ceph-$OSD_ID"
  echo "[object-store] reusing osd.$OSD_ID at $OSD_DATA"
fi
ceph-osd -i "$OSD_ID" -c "$CONF" --osd-data "$OSD_DATA"

echo "[object-store] waiting for osd.$OSD_ID to be up"
for attempt in $(seq 1 60); do
  ceph osd stat 2>/dev/null | grep -q '1 up' && break
  if [ "$attempt" = 60 ]; then
    echo "[object-store] FAILED: osd.$OSD_ID not up after 60 s" >&2
    ceph osd stat >&2 || true
    exit 1
  fi
  sleep 1
done
ceph osd crush add "osd.$OSD_ID" 1.0 root=default host=localhost >/dev/null 2>&1 || true

radosgw-admin user create --uid="$OBJECT_STORE_ACCESS_KEY" --display-name=tide \
  --access-key="$OBJECT_STORE_ACCESS_KEY" --secret-key="$OBJECT_STORE_SECRET_KEY" -c "$CONF" >/dev/null 2>&1 \
  || radosgw-admin user modify --uid="$OBJECT_STORE_ACCESS_KEY" \
    --access-key="$OBJECT_STORE_ACCESS_KEY" --secret-key="$OBJECT_STORE_SECRET_KEY" -c "$CONF" >/dev/null

if [ ! -f "$DATA_DIR/radosgw/ceph-rgw.a/keyring" ]; then
  ceph-authtool --create-keyring "$DATA_DIR/radosgw/ceph-rgw.a/keyring" --gen-key -n client.rgw.a
  ceph auth add client.rgw.a mon 'allow rwx' osd 'allow rwx' -i "$DATA_DIR/radosgw/ceph-rgw.a/keyring"
fi

echo "[object-store] starting radosgw on port ${OBJECT_STORE_PORT}"
exec radosgw -n client.rgw.a -c "$CONF" --keyring "$DATA_DIR/radosgw/ceph-rgw.a/keyring" -f
