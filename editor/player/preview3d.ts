/** The 3D Play preview inside the editor's locked frame (see preview-core.ts). */
import { playProject3D } from '../../src/world3d/project3d';
import { startPreview } from './preview-core';

startPreview((project, opts) => playProject3D(project, opts));
