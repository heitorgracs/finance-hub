/// <reference types="vite/client" />
import type { DropdownMenuItem } from '../ui/DataTableControls';

type Hook = (onError: (message: string) => void) => DropdownMenuItem | null;

/** `src/dev/` stays out of the published app: there, this finds nothing. */
const [tools] = Object.values(import.meta.glob<{ useDatabaseMenu: Hook }>('../../dev/databases.tsx', { eager: true }));

export const useDatabaseMenu: Hook = tools?.useDatabaseMenu ?? (() => null);
