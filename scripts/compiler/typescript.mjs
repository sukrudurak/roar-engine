// TypeDoc, tsup and declaration inspection require the synchronous compiler API.
import ts from 'typescript';
if (typeof ts.createSourceFile !== 'function') throw new Error('Missing TypeScript compiler API in the build workspace');
export default ts;
