/**
 * Documento de dados (formato do arquivo agenda-financeira.json) e suas operações.
 * Puro (sem Node/DOM): usado pelo servidor local, pelo desktop e pelo celular.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
export const COLLECTIONS = ['categories', 'transactions', 'recurring', 'events', 'media', 'accounts', 'transfers', 'serviceTypes', 'clients', 'services'] as const;
export type Col = (typeof COLLECTIONS)[number];

export interface DataDoc {
  app: 'agenda-financeira';
  format: 1;
  updatedAt: string;
  collections: Record<Col, Record<string, any>>;
  kv: Record<string, unknown>;
}

export type Op =
  | { op: 'replaceCol'; col: Col; items: any[] }
  | { op: 'snapshot'; label: string }
  | { op: 'put'; col: Col; item: any }
  | { op: 'putMany'; col: Col; items: any[] }
  | { op: 'remove'; col: Col; id: string }
  | { op: 'setKV'; key: string; value: unknown }
  | { op: 'clearAll'; keepMedia?: boolean };

export function emptyDoc(): DataDoc {
  const collections = {} as DataDoc['collections'];
  for (const c of COLLECTIONS) collections[c] = {};
  return { app: 'agenda-financeira', format: 1, updatedAt: new Date().toISOString(), collections, kv: {} };
}

const isCol = (c: unknown): c is Col => typeof c === 'string' && (COLLECTIONS as readonly string[]).includes(c);
const validId = (id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.length <= 200;

/** Aplica uma operação ao documento (função pura de validação + mutação). Lança erro se inválida. */
export function applyOp(doc: DataDoc, op: Op): void {
  switch (op?.op) {
    case 'put':
    case 'putMany': {
      if (!isCol(op.col)) throw new Error('Coleção inválida');
      const items = op.op === 'put' ? [op.item] : op.items;
      if (!Array.isArray(items)) throw new Error('Itens inválidos');
      for (const it of items) {
        if (!it || typeof it !== 'object' || !validId(it.id)) throw new Error('Registro sem id');
        // Binários de mídia nunca vão para o JSON (ficam em dados/midia/).
        const { blob: _b, ...rest } = it;
        doc.collections[op.col][it.id] = op.col === 'media' ? rest : it;
      }
      break;
    }
    case 'replaceCol': {
      if (!isCol(op.col) || op.col === 'media' || !Array.isArray(op.items)) throw new Error('Substituição inválida');
      const next: Record<string, any> = {};
      for (const it of op.items) {
        if (!it || typeof it !== 'object' || !validId(it.id)) throw new Error('Registro sem id');
        next[it.id] = it;
      }
      doc.collections[op.col] = next;
      break;
    }
    case 'snapshot':
      // Tratado em DataFile.apply (cópia do arquivo); não altera os dados.
      return;
    case 'remove':
      if (!isCol(op.col) || !validId(op.id)) throw new Error('Remoção inválida');
      delete doc.collections[op.col][op.id];
      break;
    case 'setKV':
      if (typeof op.key !== 'string' || !op.key) throw new Error('Chave inválida');
      doc.kv[op.key] = op.value;
      break;
    case 'clearAll': {
      const media = doc.collections.media;
      const fresh = emptyDoc();
      if (op.keepMedia) fresh.collections.media = media;
      doc.collections = fresh.collections;
      doc.kv = {};
      break;
    }
    default:
      throw new Error('Operação desconhecida');
  }
  doc.updatedAt = new Date().toISOString();
}

