import type { TypeDef } from './law.js';

export interface InForce {
  list: string[];
  from: TypeDef;
}

export function listInForce(type: TypeDef): InForce | null {
  for (let at: TypeDef | null = type; at !== null; at = at.parent) {
    if (at.mayUse !== null) return { list: at.mayUse, from: at };
  }
  return null;
}

export function allows(list: string[], target: TypeDef): boolean {
  for (let at: TypeDef | null = target; at !== null; at = at.parent) if (list.includes(at.id)) return true;
  return false;
}

export function mayUsePart(type: TypeDef, gap = ' '): string | null {
  const inForce = listInForce(type);
  if (inForce === null) return null;
  const list = inForce.list.length === 0 ? 'nothing' : inForce.list.join(', ');
  return inForce.from === type ? list : `${list}${gap}(from ${inForce.from.id})`;
}
