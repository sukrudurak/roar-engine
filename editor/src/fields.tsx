/** Small form fields shared by the 2D and 3D inspectors (kept apart so the two inspectors do not import each other). */

export function Num({ label, value, onChange, step = 1, min, keyName }: { label: string; value: number | undefined; onChange: (v: number) => void; step?: number; min?: number; keyName: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input type="number" step={step} min={min} value={Number.isFinite(value) ? Number(value) : 0} data-key={keyName} onChange={(e) => onChange(e.target.value === '' ? 0 : Number(e.target.value))} />
    </label>
  );
}

export function Colour({ label, value, onChange }: { label: string; value: string | undefined; onChange: (v: string) => void }) {
  const v = value && /^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff';
  return (
    <label className="field colour">
      <span>{label}</span>
      <input type="color" value={v} onChange={(e) => onChange(e.target.value)} />
      <input type="text" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
