import { createStore } from './store';

/** The library moon under the pointer in the galaxy (name, kind and screen position for its tag). */
export interface HoveredLibrary {
  name: string;
  dev: boolean;
  ecosystem: string;
  x: number;
  y: number;
}
export const libraryHoverStore = createStore<{ hovered: HoveredLibrary | null }>({ hovered: null });
