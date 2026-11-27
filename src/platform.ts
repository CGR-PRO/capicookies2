/**
 * Integração com a plataforma (web, desktop Electron, celular Capacitor).
 * Os componentes usam só estas funções; cada versão instalável fornece a sua ponte.
 */

export type PlatformKind = 'web' | 'desktop' | 'mobile';

interface NativeBridge {
  kind: 'desktop' | 'mobile';
  /** Salva um arquivo escolhendo o local (desktop) ou compartilhando (celular). Devolve o caminho/descrição, ou null se cancelado. */
  saveFile(name: string, data: Blob): Promise<string | null>;
  /** Abre uma pasta ou link no sistema. */
  openExternal?(url: string): Promise<void>;
  openDataFolder?(): Promise<void>;
  /** Token do GitHub guardado de forma cifrada pelo sistema (somente desktop). */
  getUpdateToken?(): Promise<string | null>;
  setUpdateToken?(token: string | null): Promise<void>;
  /** Celular: implementa a API local de dados (/api/dados) sobre o armazenamento do app. */
  dataFetch?: typeof fetch;
  appInfo?(): Promise<{ version: string; platform: string; dataDir?: string }>;
}

declare global {
  interface Window {
    agendaNative?: NativeBridge;
  }
}

export function platform(): PlatformKind {
  return typeof window !== 'undefined' && window.agendaNative ? window.agendaNative.kind : 'web';
}

export function native(): NativeBridge | undefined {
  return typeof window !== 'undefined' ? window.agendaNative : undefined;
}

/** Salva/baixa um arquivo. No navegador usa o download padrão. */
export async function saveFile(name: string, data: Blob): Promise<string | null> {
  const n = native();
  if (n) return n.saveFile(name, data);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return name;
}

export async function openExternal(url: string): Promise<void> {
  const n = native();
  if (n?.openExternal) return n.openExternal(url);
  window.open(url, '_blank', 'noopener,noreferrer');
}
