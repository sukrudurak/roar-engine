import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { graphMaterial, starterGraph, type ShaderGraph } from '../../src/engine3d/shaderGraph';

export function ShaderEditor({
  initial,
  apply,
}: {
  initial?: ShaderGraph;
  apply: (graph: ShaderGraph) => void;
}) {
  const [open, setOpen] = useState(false),
    [error, setError] = useState(''),
    [ready, setReady] = useState(false);
  const read = useRef<(() => ShaderGraph) | null>(null);
  function close() {
    read.current = null;
    setReady(false);
    setOpen(false);
    setError('');
  }
  function save() {
    try {
      if (!read.current) return;
      const graph = structuredClone(read.current());
      graphMaterial(graph);
      apply(graph);
      close();
    } catch (e) {
      setError(String(e));
    }
  }
  return (
    <>
      <button onClick={() => setOpen(true)}>Edit nodes</button>
      {open &&
        createPortal(
          <dialog
            ref={(d) => {
              if (d && !d.open) d.showModal();
            }}
            onCancel={close}
            aria-label="Shader nodes"
            style={{
              width: '96vw',
              height: '94vh',
              padding: 0,
              background: '#101318',
              color: 'white',
              border: '1px solid #444',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div style={{ display: 'flex', gap: 12, padding: 10, alignItems: 'center' }}>
              <button disabled={!ready} onClick={save}>
                Apply graph
              </button>
              <button onClick={close}>Cancel</button>
              <span role="alert">
                {error ||
                  'Only the node graph and layout are saved. Custom source and preview images stay in the preview.'}
              </span>
            </div>
            <iframe
              title="Shader Studio"
              src="./shader.html"
              style={{ flex: 1, border: 0, width: '100%' }}
              onLoad={(e) => {
                try {
                  const frame = e.currentTarget.contentWindow as Window & {
                    editGraph: (g: ShaderGraph) => () => ShaderGraph;
                  };
                  read.current = frame.editGraph(structuredClone(initial ?? starterGraph()));
                  setReady(true);
                } catch (e) {
                  setError(String(e));
                }
              }}
            />
          </dialog>,
          document.body,
        )}
    </>
  );
}
