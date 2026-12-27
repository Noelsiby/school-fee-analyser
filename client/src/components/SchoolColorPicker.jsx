import { applyBrand, brandSafe } from '../utils/school';

const SWATCHES = ['#1e3a8a', '#0f766e', '#166534', '#7c2d12', '#9f1239', '#6b21a8', '#1f2937', '#b45309'];

/** Choose the school's main colour. Changes show straight away (the whole page uses it). */
export default function SchoolColorPicker({ value, onChange }) {
  const current = brandSafe(value || '#1e3a8a');
  const pick = (c) => { applyBrand(c); onChange(c); };
  return (
    <div className="sw-color">
      <span className="sw-color-label">School colour</span>
      <div className="sw-color-row">
        {SWATCHES.map((c) => (
          <button type="button" key={c} className={`sw-swatch ${current === brandSafe(c) ? 'on' : ''}`} style={{ background: c }}
            onClick={() => pick(c)} aria-label={`Colour ${c}`} aria-pressed={current === brandSafe(c)} />
        ))}
        <label className="sw-swatch sw-swatch-custom" title="Choose any colour">
          <input type="color" value={current} onChange={(e) => pick(e.target.value)} aria-label="Choose any colour" />
          <span>+</span>
        </label>
      </div>
      <small>Used for the menu, buttons and headings. We pick it from your logo; change it any time.</small>
    </div>
  );
}
