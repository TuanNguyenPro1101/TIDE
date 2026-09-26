#!/bin/bash
# Single-container Ceph RGW fixture for dev/CI/delivery-test (BRIEF-OS1 Part A/B).
#
# quay.io/ceph/ceph does not ship a one-container "demo" entrypoint the way
# quay.io/ceph/demo used to (that image is banned: single-platform manifest,
# fails C1). This script bootstraps the minimum a single RGW needs — one mon,
# one mgr, one OSD — inside the *same* unmodified image, with no privileged
# flag, no host device and no host networking (C2).
#
# The OSD uses the `memstore` backend (in-process RAM, no block device, no
# loop mount) precisely because a real device needs a loop mount, which needs
# a privileged container. Ruling (see BRIEF-OS1 handback): this makes the
# fixture's data ephemeral across a container restart — acceptable for a
# test/dev fixture that is fully reseeded on every demo-up/CI run, and never
# the store of record. Never point this at durable data.
set -euo pipefail

OBJECT_STORE_ACCESS_KEY="${OBJECT_STORE_ACCESS_KEY:-tide-object-store}"
OBJECT_STORE_SECRET_KEY="${OBJECT_STORE_SECRET_KEY:-tide_object_store_password}"
# Fixed, not env-driven: Kubernetes injects a same-named `OBJECT_STORE_PORT`
# service-link variable into every pod in the namespace once a Service named
# `object-store` exists (`tcp://<cluster-ip>:9000`) — that shadowed a prior
# `${OBJECT_STORE_PORT:-9000}` default here and made RGW fail to parse its own
# frontend port. The port is 9000 on every surface (AGENTS.md/BRIEF-OS1: "keep
# the host port 127.0.0.1:9000"), so there is nothing to make configurable.
OBJECT_STORE_PORT=9000

FSID=$(cat /proc/sys/kernel/random/uuid)
CONF=/etc/ceph/ceph.conf
mkdir -p /etc/ceph /var/lib/ceph/mon/ceph-a /var/lib/ceph/mgr/ceph-a \
  /var/lib/ceph/osd/ceph-0 /var/lib/ceph/bootstrap-osd /var/lib/ceph/radosgw/ceph-rgw.a \
  /var/run/ceph

cat > "$CONF" <<EOF
[global]
fsid = $FSID
mon host = 127.0.0.1
mon initial members = a
public network = 127.0.0.1/32
cluster network = 127.0.0.1/32
auth cluster required = cephx
auth service required = cephx
auth client required = cephx
osd pool default size = 1
osd pool default min size = 1
osd crush chooseleaf type = 0
mon allow pool delete = true
osd objectstore = memstore
memstore device bytes = 536870912
rgw frontends = beast port=${OBJECT_STORE_PORT}
EOF

ceph-authtool --create-keyring /etc/ceph/ceph.client.admin.keyring --gen-key -n client.admin \
  --cap mon 'allow *' --cap osd 'allow *' --cap mds 'allow *' --cap mgr 'allow *'
ceph-authtool --create-keyring /var/lib/ceph/bootstrap-osd/ceph.keyring --gen-key -n client.bootstrap-osd \
  --cap mon 'profile bootstrap-osd'
ceph-authtool --create-keyring /tmp/ceph.mon.keyring --gen-key -n mon. --cap mon 'allow *'
ceph-authtool /tmp/ceph.mon.keyring --import-keyring /etc/ceph/ceph.client.admin.keyring
ceph-authtool /tmp/ceph.mon.keyring --import-keyring /var/lib/ceph/bootstrap-osd/ceph.keyring

monmaptool --create --add a 127.0.0.1 --fsid "$FSID" /tmp/monmap >/dev/null

ceph-mon --mkfs -i a --monmap /tmp/monmap --keyring /tmp/ceph.mon.keyring --mon-data /var/lib/ceph/mon/ceph-a
cp /etc/ceph/ceph.client.admin.keyring /var/lib/ceph/mon/ceph-a/keyring
ceph-mon -i a --mon-data /var/lib/ceph/mon/ceph-a -c "$CONF"

echo "[object-store] waiting for mon quorum"
for _ in $(seq 1 30); do
  ceph -s >/dev/null 2>&1 && break
  sleep 1
done

ceph auth get-or-create mgr.a mon 'allow profile mgr' osd 'allow *' mds 'allow *' \
  -o /var/lib/ceph/mgr/ceph-a/keyring
ceph-mgr -i a -c "$CONF"

OSD_ID=$(ceph osd create)
ceph-authtool --create-keyring "/var/lib/ceph/osd/ceph-$OSD_ID/keyring" --gen-key -n "osd.$OSD_ID"
ceph auth add "osd.$OSD_ID" osd 'allow *' mon 'allow rwx' -i "/var/lib/ceph/osd/ceph-$OSD_ID/keyring"
ceph-osd -i "$OSD_ID" --mkfs -c "$CONF" --osd-data "/var/lib/ceph/osd/ceph-$OSD_ID"
ceph-osd -i "$OSD_ID" -c "$CONF" --osd-data "/var/lib/ceph/osd/ceph-$OSD_ID"

echo "[object-store] waiting for osd.$OSD_ID to be up"
for _ in $(seq 1 30); do
  ceph osd stat 2>/dev/null | grep -q '1 up' && break
  sleep 1
done
ceph osd crush add "osd.$OSD_ID" 1.0 root=default host=localhost >/dev/null 2>&1 || true

radosgw-admin user create --uid="$OBJECT_STORE_ACCESS_KEY" --display-name=tide \
  --access-key="$OBJECT_STORE_ACCESS_KEY" --secret-key="$OBJECT_STORE_SECRET_KEY" -c "$CONF" >/dev/null 2>&1 \
  || radosgw-admin user modify --uid="$OBJECT_STORE_ACCESS_KEY" \
    --access-key="$OBJECT_STORE_ACCESS_KEY" --secret-key="$OBJECT_STORE_SECRET_KEY" -c "$CONF" >/dev/null

ceph-authtool --create-keyring /var/lib/ceph/radosgw/ceph-rgw.a/keyring --gen-key -n client.rgw.a
ceph auth add client.rgw.a mon 'allow rwx' osd 'allow rwx' -i /var/lib/ceph/radosgw/ceph-rgw.a/keyring

echo "[object-store] starting radosgw on port ${OBJECT_STORE_PORT}"
exec radosgw -n client.rgw.a -c "$CONF" --keyring /var/lib/ceph/radosgw/ceph-rgw.a/keyring -f
