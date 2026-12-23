import type { Boot } from '../../core/types.ts';

declare global {
  interface Window {
    /** Written into the page by cli/page.ts. */
    __QSHEET_BOOT__?: Boot;
    /** The large libraries loaded so far, by name. See engines.ts. */
    __QSHEET_ENGINES__?: Record<string, unknown>;
    /** True once the page is drawn. Tests wait for it. */
    __QSHEET_READY__?: boolean;
  }
}
