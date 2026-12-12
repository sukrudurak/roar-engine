/** The 2D Play preview inside the editor's locked frame (see preview-core.ts). */
import { playProject } from '../../src/index';
import { startPreview } from './preview-core';

startPreview((project, opts) => playProject(project, opts));
