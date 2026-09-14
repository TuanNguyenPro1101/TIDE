import { parseA1, type CellAddr } from '@tide/calc-engine';
import type { PublishBindingBand, PublishBindingBandAxis } from '@tide/shared';

import type { BindingDeclaration } from './types';

export interface ExpandedBandBinding {
  readonly declaration: BindingDeclaration;
  readonly bandIndex: number;
}

export interface BandCollision {
  readonly sheetName: string;
  readonly cellRef: string;
  readonly firstBandIndex: number;
  readonly secondBandIndex: number;
}

export interface BandExpansionIssue {
  readonly code: 'BINDING_BAND_ANCHOR_INVALID' | 'BINDING_BAND_AXIS_DUPLICATE';
  readonly sheetName: string;
  readonly cellRef: string;
  readonly params: Readonly<Record<string, unknown>>;
}

export interface ExpandedBindingBands {
  readonly bindings: readonly ExpandedBandBinding[];
  readonly collisions: readonly BandCollision[];
  readonly issues: readonly BandExpansionIssue[];
}

interface AxisValue {
  readonly field: PublishBindingBandAxis['field'];
  readonly value: number | string | null;
}

function columnName(col: number): string {
  let value = col + 1;
  let result = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }
  return result;
}

function cellRef(addr: CellAddr): string {
  return `${columnName(addr.col)}${addr.row + 1}`;
}

function cellKey(sheetName: string, addr: CellAddr): string {
  return `${sheetName}!${addr.row}:${addr.col}`;
}

function axisValue(axis: PublishBindingBandAxis, index: number): AxisValue {
  return {
    field: axis.field,
    value: axis.values[index] as AxisValue['value'],
  };
}

function offsetForDirection(
  axes: readonly PublishBindingBandAxis[],
  indexes: readonly number[],
  direction: 'ROW' | 'COLUMN',
): number {
  let offset = 0;
  for (let axisIndex = 0; axisIndex < axes.length; axisIndex += 1) {
    const axis = axes[axisIndex];
    if (axis?.direction !== direction) continue;
    let stride = 1;
    // The last axis declared in this direction is the least-significant
    // digit. There is deliberately no step: bands describe contiguous cells.
    for (let laterIndex = axisIndex + 1; laterIndex < axes.length; laterIndex += 1) {
      const laterAxis = axes[laterIndex];
      if (laterAxis?.direction === direction) {
        stride *= laterAxis.values.length;
      }
    }
    offset += (indexes[axisIndex] ?? 0) * stride;
  }
  return offset;
}

function expandOneBand(
  band: PublishBindingBand,
  bandIndex: number,
): { readonly bindings: readonly ExpandedBandBinding[]; readonly issue?: BandExpansionIssue } {
  let anchor: CellAddr;
  try {
    anchor = parseA1(`${band.sheetName}!${band.anchorCellRef.trim().toUpperCase().replace(/\$/g, '')}`);
  } catch {
    return {
      bindings: [],
      issue: {
        code: 'BINDING_BAND_ANCHOR_INVALID',
        sheetName: band.sheetName,
        cellRef: band.anchorCellRef,
        params: { bandIndex },
      },
    };
  }
  if (anchor.row < 0 || anchor.col < 0) {
    return {
      bindings: [],
      issue: {
        code: 'BINDING_BAND_ANCHOR_INVALID',
        sheetName: band.sheetName,
        cellRef: band.anchorCellRef,
        params: { bandIndex },
      },
    };
  }

  const fields = band.axes.map((axis) => axis.field);
  if (new Set(fields).size !== fields.length) {
    return {
      bindings: [],
      issue: {
        code: 'BINDING_BAND_AXIS_DUPLICATE',
        sheetName: band.sheetName,
        cellRef: band.anchorCellRef,
        params: { bandIndex, fields },
      },
    };
  }

  const bindings: ExpandedBandBinding[] = [];
  const indexes = new Array<number>(band.axes.length).fill(0);
  const visit = (axisIndex: number) => {
    if (axisIndex === band.axes.length) {
      const values = band.axes.map((axis, index) => axisValue(axis, indexes[index] ?? 0));
      const row = anchor.row + offsetForDirection(band.axes, indexes, 'ROW');
      const col = anchor.col + offsetForDirection(band.axes, indexes, 'COLUMN');
      const address = { sheet: band.sheetName, row, col };
      let indicatorId = band.indicatorId;
      let periodOffset = band.periodOffset;
      let currencyCode = band.currencyCode;
      let dimTupleId = band.dimTupleId;
      for (const current of values) {
        if (current.field === 'indicatorId') indicatorId = current.value as string;
        if (current.field === 'periodOffset') periodOffset = current.value as number;
        if (current.field === 'currencyCode') currencyCode = current.value as string | null;
        if (current.field === 'dimTupleId') dimTupleId = current.value as string;
      }
      bindings.push({
        bandIndex,
        declaration: {
          sheetName: band.sheetName,
          cellRef: cellRef(address),
          direction: band.direction,
          indicatorId,
          dimTupleId,
          ...(periodOffset === undefined ? {} : { periodOffset }),
          ...(band.periodGrain === undefined ? {} : { periodGrain: band.periodGrain }),
          ...(band.entityScope === undefined ? {} : { entityScope: band.entityScope }),
          inputMode: band.inputMode,
          sourceType: band.sourceType,
          componentKey: band.componentKey,
          ...(currencyCode === undefined ? {} : { currencyCode }),
          ...(band.adjustmentReason === undefined ? {} : { adjustmentReason: band.adjustmentReason }),
        },
      });
      return;
    }
    const axis = band.axes[axisIndex];
    if (!axis) return;
    for (let index = 0; index < axis.values.length; index += 1) {
      indexes[axisIndex] = index;
      visit(axisIndex + 1);
    }
  };
  visit(0);
  return { bindings };
}

export function expandBindingBands(
  bands: readonly PublishBindingBand[],
): ExpandedBindingBands {
  const bindings: ExpandedBandBinding[] = [];
  const issues: BandExpansionIssue[] = [];
  for (let bandIndex = 0; bandIndex < bands.length; bandIndex += 1) {
    const band = bands[bandIndex];
    if (!band) continue;
    const expanded = expandOneBand(band, bandIndex);
    bindings.push(...expanded.bindings);
    if (expanded.issue) issues.push(expanded.issue);
  }

  const seen = new Map<string, ExpandedBandBinding>();
  const collisionKeys = new Set<string>();
  const collisions: BandCollision[] = [];
  for (const expanded of bindings) {
    const addr = parseA1(`${expanded.declaration.sheetName}!${expanded.declaration.cellRef}`);
    const key = cellKey(expanded.declaration.sheetName, addr);
    const previous = seen.get(key);
    if (previous && previous.bandIndex !== expanded.bandIndex) {
      const firstBandIndex = Math.min(previous.bandIndex, expanded.bandIndex);
      const secondBandIndex = Math.max(previous.bandIndex, expanded.bandIndex);
      const collisionKey = `${key}\u0000${firstBandIndex}\u0000${secondBandIndex}`;
      if (!collisionKeys.has(collisionKey)) {
        collisions.push({
          sheetName: expanded.declaration.sheetName,
          cellRef: expanded.declaration.cellRef,
          firstBandIndex,
          secondBandIndex,
        });
        collisionKeys.add(collisionKey);
      }
    } else if (!previous) {
      seen.set(key, expanded);
    }
  }
  return { bindings, collisions, issues };
}
