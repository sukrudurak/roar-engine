/**
 * Roar Engine → New: pick a ready game to start from. Each card shows a small picture of the template's first scene.
 */
import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { RoarProject } from 'roar-engine';
import { TEMPLATES, type Template } from './templates';

/** A tiny drawing of the first scene (shapes and text only). */
function Thumb({ t }: { t: Template }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const p = t.make(), c = ref.current!, g = c.getContext('2d')!;
    const k = c.width / p.game.width;
    const s = p.scenes.find((x) => x.id === p.startScene) ?? p.scenes[0];
    g.fillStyle = s.background ?? p.game.background ?? '#222';
    g.fillRect(0, 0, c.width, c.height);
    for (const o of s.objects) {
      if (o.visible === false) continue;
      g.fillStyle = o.color ?? '#fff';
      if (o.kind === 'rect') g.fillRect((o.x - (o.width ?? 0) / 2) * k, (o.y - (o.height ?? 0) / 2) * k, (o.width ?? 0) * k, (o.height ?? 0) * k);
      else if (o.kind === 'circle') { g.beginPath(); g.arc(o.x * k, o.y * k, Math.max(1.5, (o.radius ?? 8) * k), 0, Math.PI * 2); g.fill(); }
    }
  }, [t]);
  return <canvas ref={ref} width={192} height={108} className="tpl-thumb" />;
}

export function NewProjectDialog({ onPick, onClose }: { onPick: (p: RoarProject) => void; onClose: () => void }) {
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} data-testid="new-dialog">
        <div className="modal-head"><b>Start a new game</b><button className="icon" onClick={onClose} title="Close"><X size={16} /></button></div>
        <p className="hint">Pick a ready game to change, or start empty. Your current project is replaced, so press Save first if you want to keep it.</p>
        <div className="tpl-grid">
          {TEMPLATES.map((t) => (
            <button key={t.id} className="tpl-card" style={{ borderColor: t.colour }} data-template={t.id} onClick={() => onPick(t.make())}>
              <Thumb t={t} />
              <b>{t.name}</b>
              <span>{t.about}</span>
              <small>Learn: {t.learn}</small>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
