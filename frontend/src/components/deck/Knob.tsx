import { useRef } from 'react';

/**
 * A rotary knob, like on music gear: drag up/down (or scroll, or use the arrow keys) to turn it.
 * It is an ARIA slider, so screen readers and keyboards treat it like any other slider.
 */
export function Knob({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (v: number) => void;
}) {
  const drag = useRef<{ y: number; v: number } | null>(null);
  const t = (value - min) / (max - min);
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));

  return (
    <div className="knob">
      <div
        className="knob__dial"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={display}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { y: e.clientY, v: value };
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          // 160 px of travel turns the knob from one end to the other.
          onChange(clamp(drag.current.v + ((drag.current.y - e.clientY) / 160) * (max - min)));
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onWheel={(e) => onChange(clamp(value + (e.deltaY < 0 ? step : -step) * Math.max(1, Math.round((max - min) / step / 40))))}
        onKeyDown={(e) => {
          const big = Math.max(step, (max - min) / 10);
          const next =
            e.key === 'ArrowUp' || e.key === 'ArrowRight'
              ? value + step
              : e.key === 'ArrowDown' || e.key === 'ArrowLeft'
                ? value - step
                : e.key === 'PageUp'
                  ? value + big
                  : e.key === 'PageDown'
                    ? value - big
                    : e.key === 'Home'
                      ? min
                      : e.key === 'End'
                        ? max
                        : null;
          if (next === null) return;
          e.preventDefault();
          onChange(clamp(next));
        }}
      >
        <span className="knob__needle" style={{ transform: `rotate(${-135 + t * 270}deg)` }} aria-hidden />
      </div>
      <span className="knob__label">{label}</span>
      <span className="knob__value">{display}</span>
    </div>
  );
}
