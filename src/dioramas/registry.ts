import type { DioramaBlueprint } from '../engine/blueprint';
import type { DioramaModule } from '../engine/types';

export interface RegisteredDiorama {
  module: DioramaModule;
  folder: string;
  notesMarkdown: string;
  blueprint?: DioramaBlueprint;
}

const moduleFiles = import.meta.glob<{ default: DioramaModule }>('./d*/index.ts', {
  eager: true
});

const noteFiles = import.meta.glob<string>('./d*/notes.md', {
  query: '?raw',
  import: 'default',
  eager: true
});

const blueprintFiles = import.meta.glob<{ default: DioramaBlueprint }>('./d*/blueprint.json', {
  eager: true
});

function extractFolder(path: string): string {
  const parts = path.split('/');
  return parts[1] ?? path;
}

/**
 * Auto-discovers every diorama folder under src/dioramas/d* /index.ts
 * along with its notes.md and optional blueprint.json.
 * Adding a new diorama requires ZERO edits to core files, avoiding merge conflicts.
 */
export function getRegisteredDioramas(): RegisteredDiorama[] {
  const entries: RegisteredDiorama[] = [];

  for (const [path, loaded] of Object.entries(moduleFiles)) {
    if (!loaded?.default?.meta?.id) continue;
    const folder = extractFolder(path);
    const noteKey = `./${folder}/notes.md`;
    const bpKey = `./${folder}/blueprint.json`;
    entries.push({
      module: loaded.default,
      folder,
      notesMarkdown: noteFiles[noteKey] ?? '',
      blueprint: blueprintFiles[bpKey]?.default
    });
  }

  return entries.sort((a, b) => a.module.meta.id.localeCompare(b.module.meta.id));
}

export function findDioramaById(id: string): RegisteredDiorama | undefined {
  return getRegisteredDioramas().find((entry) => entry.module.meta.id === id);
}
