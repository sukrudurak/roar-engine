// TypeDoc 0.28's glob walker calls matchOne, removed in minimatch 11.
// Roar has a fixed list of entry files, so use the converter directly.
import { Application, TSConfigReader, TypeDocReader } from 'typedoc'
import ts from './typescript.mjs'
import { basename, extname } from 'node:path'

const app = await Application.bootstrapWithPlugins({}, [new TypeDocReader(), new TSConfigReader()])
const program = ts.createProgram(app.options.getFileNames(), app.options.getCompilerOptions())
const entries = app.options.getValue('entryPoints').map(path => {
  const sourceFile = program.getSourceFile(path)
  if (!sourceFile) throw new Error(`Missing API entry file ${path}`)
  return { displayName: basename(path, extname(path)), program, sourceFile }
})
if (!entries.length) throw new Error('No API entry files configured')
const diagnostics = ts.getPreEmitDiagnostics(program)
if (diagnostics.length) app.logger.diagnostics(diagnostics)
if (!app.logger.hasErrors()) {
  const project = app.converter.convert(entries)
  app.validate(project)
  await app.generateDocs(project, app.options.getValue('out'))
}
if (app.logger.hasErrors()) process.exitCode = 1
