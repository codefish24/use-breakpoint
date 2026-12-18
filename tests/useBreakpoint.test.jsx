import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import * as api from '../src/lib/useBreakpoint.jsx';
import {
  AUTO_PRESET_DEFAULTS,
  BREAKPOINTS_BOOTSTRAP,
  BREAKPOINTS_DEFAULT,
  BREAKPOINTS_TAILWIND,
  RESPONSIVE_PRESETS,
  buildBreakpointFlags,
  detectFramework,
  getBreakpointName,
  resolveBreakpoints,
  resolveResponsiveValue,
  resolveThreshold,
  useBreakpoint,
} from '../src/lib/useBreakpoint.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// ---------------------------------------------------------------------------
// Pure helpers — breakpoint resolution
// ---------------------------------------------------------------------------

describe('getBreakpointName', () => {
  it('resolves Tailwind breakpoints at exact boundaries', () => {
    expect(getBreakpointName(0, BREAKPOINTS_TAILWIND)).toBe('xs');
    expect(getBreakpointName(639, BREAKPOINTS_TAILWIND)).toBe('xs');
    expect(getBreakpointName(640, BREAKPOINTS_TAILWIND)).toBe('sm');
    expect(getBreakpointName(767, BREAKPOINTS_TAILWIND)).toBe('sm');
    expect(getBreakpointName(768, BREAKPOINTS_TAILWIND)).toBe('md');
    expect(getBreakpointName(1023, BREAKPOINTS_TAILWIND)).toBe('md');
    expect(getBreakpointName(1024, BREAKPOINTS_TAILWIND)).toBe('lg');
    expect(getBreakpointName(1280, BREAKPOINTS_TAILWIND)).toBe('xl');
    expect(getBreakpointName(1536, BREAKPOINTS_TAILWIND)).toBe('2xl');
    expect(getBreakpointName(9999, BREAKPOINTS_TAILWIND)).toBe('2xl');
  });

  it('resolves Bootstrap breakpoints', () => {
    expect(getBreakpointName(575, BREAKPOINTS_BOOTSTRAP)).toBe('xs');
    expect(getBreakpointName(576, BREAKPOINTS_BOOTSTRAP)).toBe('sm');
    expect(getBreakpointName(1000, BREAKPOINTS_BOOTSTRAP)).toBe('lg');
    expect(getBreakpointName(1400, BREAKPOINTS_BOOTSTRAP)).toBe('xxl');
  });

  it('handles unsorted custom maps', () => {
    const bps = { wide: 900, compact: 0, regular: 500 };
    expect(getBreakpointName(600, bps)).toBe('regular');
    expect(getBreakpointName(1000, bps)).toBe('wide');
    expect(getBreakpointName(10, bps)).toBe('compact');
  });

  it('falls back to the smallest breakpoint when width is below every entry', () => {
    expect(getBreakpointName(50, { a: 100, b: 200 })).toBe('a');
  });
});

describe('buildBreakpointFlags', () => {
  it('marks the exact range [min, nextMin) for each breakpoint', () => {
    expect(buildBreakpointFlags(700, BREAKPOINTS_TAILWIND)).toEqual({
      isXs: false, isSm: true, isMd: false, isLg: false, isXl: false, is2xl: false,
    });
  });

  it('flips at boundaries: 640 is sm (not xs), 1536 is 2xl', () => {
    const at640 = buildBreakpointFlags(640, BREAKPOINTS_TAILWIND);
    expect(at640.isXs).toBe(false);
    expect(at640.isSm).toBe(true);
    expect(buildBreakpointFlags(1536, BREAKPOINTS_TAILWIND).is2xl).toBe(true);
  });

  it('derives flag names from custom map keys (dashes stripped)', () => {
    const flags = buildBreakpointFlags(150, { mobile: 0, 'ultra-wide': 100 });
    expect(flags.isMobile).toBe(false);
    expect(flags.isUltrawide).toBe(true);
  });
});

describe('resolveThreshold', () => {
  it('reads from the active map first, then Tailwind defaults, then fallback', () => {
    expect(resolveThreshold(BREAKPOINTS_BOOTSTRAP, 'md')).toBe(768);
    expect(resolveThreshold(BREAKPOINTS_BOOTSTRAP, 'lg')).toBe(992);
    expect(resolveThreshold({ compact: 0, wide: 900 }, 'md')).toBe(768);
    expect(resolveThreshold(undefined, 'md')).toBe(768);
    expect(resolveThreshold({}, 'unknown', 42)).toBe(42);
  });
});

describe('resolveResponsiveValue', () => {
  it('walks presets from the largest breakpoint down', () => {
    const gap = RESPONSIVE_PRESETS.gap;
    expect(resolveResponsiveValue(gap, 500, BREAKPOINTS_TAILWIND)).toBe('gap-2');
    expect(resolveResponsiveValue(gap, 640, BREAKPOINTS_TAILWIND)).toBe('gap-4');
    expect(resolveResponsiveValue(gap, 1024, BREAKPOINTS_TAILWIND)).toBe('gap-6');
    expect(resolveResponsiveValue(gap, 2000, BREAKPOINTS_TAILWIND)).toBe('gap-8');
  });

  it('falls back to the smallest breakpoint present in the map', () => {
    const map = { md: 'col-md-4' };
    expect(resolveResponsiveValue(map, 100, BREAKPOINTS_TAILWIND)).toBe('col-md-4');
    expect(resolveResponsiveValue(map, 5000, BREAKPOINTS_TAILWIND)).toBe('col-md-4');
  });

  it('resolves against custom breakpoint names', () => {
    const bps = { compact: 0, wide: 800 };
    const map = { compact: 'a', wide: 'b' };
    expect(resolveResponsiveValue(map, 100, bps)).toBe('a');
    expect(resolveResponsiveValue(map, 900, bps)).toBe('b');
  });

  it('returns undefined when no breakpoint names intersect', () => {
    expect(resolveResponsiveValue({ foo: 1 }, 640, BREAKPOINTS_TAILWIND)).toBeUndefined();
  });
});

describe('resolveBreakpoints', () => {
  it('resolves preset names to their maps', () => {
    expect(resolveBreakpoints('tailwind')).toBe(BREAKPOINTS_TAILWIND);
    expect(resolveBreakpoints('bootstrap')).toBe(BREAKPOINTS_BOOTSTRAP);
  });

  it('passes custom maps through and defaults to Tailwind', () => {
    const custom = { s: 0, l: 800 };
    expect(resolveBreakpoints(custom)).toBe(custom);
    expect(resolveBreakpoints(undefined)).toBe(BREAKPOINTS_DEFAULT);
    expect(BREAKPOINTS_DEFAULT).toBe(BREAKPOINTS_TAILWIND);
  });
});

describe('detectFramework', () => {
  it('sniffs Tailwind class names', () => {
    expect(detectFramework({ className: 'p-4 text-sm rounded' })).toBe('tailwind');
    expect(detectFramework({ className: 'md:flex lg:grid' })).toBe('tailwind');
  });

  it('sniffs Bootstrap class names', () => {
    expect(detectFramework({ className: 'row col-6' })).toBe('bootstrap');
  });

  it('returns null for unknown, empty, or missing elements', () => {
    expect(detectFramework({ className: '' })).toBeNull();
    expect(detectFramework(null)).toBeNull();
    expect(detectFramework({ className: {} })).toBeNull(); // SVG-style className object
  });
});

describe('RESPONSIVE_PRESETS registry', () => {
  it('covers every autoPreset default key', () => {
    for (const key of AUTO_PRESET_DEFAULTS) {
      expect(RESPONSIVE_PRESETS[key]).toBeDefined();
    }
  });
});

// ---------------------------------------------------------------------------
// Hook behaviour — jsdom with stubbed measurement + ResizeObserver
// ---------------------------------------------------------------------------

class MockResizeObserver {
  constructor(callback) { this.callback = callback; }
  observe() {}
  disconnect() {}
}

// A ResizeObserver test double whose `fire` pushes entries through the real
// debounced handler path, so tests exercise processResize exactly like a
// real browser resize would.
function makeResizeFirer() {
  let callback = null;
  class TriggerRO {
    constructor(cb) { callback = cb; }
    observe() {}
    disconnect() {}
  }
  return {
    Observer: TriggerRO,
    fire(element, width, height) {
      callback([{ target: element, contentRect: { width, height } }]);
    },
  };
}

// jsdom does no layout: stub the mount measurement (border-box rect minus
// padding/border) so the hook sees a fixed content-box size.
function stubMeasurement(width, height) {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0, toJSON() {},
  });
  vi.spyOn(window, 'getComputedStyle').mockReturnValue({
    paddingLeft: '0px', paddingRight: '0px', paddingTop: '0px', paddingBottom: '0px',
    borderLeftWidth: '0px', borderRightWidth: '0px', borderTopWidth: '0px', borderBottomWidth: '0px',
  });
}

function Probe({ breakpoints, options = {} }) {
  const bp = useBreakpoint({ autoAdapt: false, ...options, breakpoints });
  return <div ref={bp.ref} data-bp>{bp.breakpoint}</div>;
}

function AutoGridProbe() {
  const bp = useBreakpoint({ autoPreset: ['grid-cols'], autoAdapt: false });
  return <div ref={bp.ref} data-grid className="grid grid-cols-3" />;
}

function WindowProbe({ onRender } = {}) {
  const bp = useBreakpoint({ watchWindow: true });
  onRender?.(bp);
  return <div data-bp>{bp.breakpoint}</div>;
}

function SemanticProbe({ options = {} }) {
  const bp = useBreakpoint({ autoAdapt: false, ...options });
  return (
    <div
      ref={bp.ref}
      data-semantic
      data-mobile={String(bp.isMobile)}
      data-tablet={String(bp.isTablet)}
      data-desktop={String(bp.isDesktop)}
      data-width={String(bp.width)}
    />
  );
}

function AutoAdaptProbe({ autoAdapt }) {
  const bp = useBreakpoint({ autoAdapt });
  return <div ref={bp.ref} data-adapt className="grid grid-cols-3" />;
}

describe('useBreakpoint hook (jsdom)', () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    act(() => { root?.unmount(); });
    root = undefined;
    container.remove();
    vi.restoreAllMocks();
    vi.useRealTimers();
    delete window.ResizeObserver;
  });

  it('resolves the breakpoint from the measured element width', async () => {
    window.ResizeObserver = MockResizeObserver;
    stubMeasurement(1000, 500);
    await act(async () => {
      root = createRoot(container);
      root.render(<Probe breakpoints="tailwind" />);
    });
    // 1000px: tailwind md is 768–1024
    expect(container.querySelector('[data-bp]').textContent).toBe('md');
  });

  it('updates breakpoint when the breakpoints map switches at a constant width', async () => {
    window.ResizeObserver = MockResizeObserver;
    stubMeasurement(1000, 500);
    await act(async () => {
      root = createRoot(container);
      root.render(<Probe breakpoints="tailwind" />);
    });
    expect(container.querySelector('[data-bp]').textContent).toBe('md');

    // No resize in between — same measured width, only the map changes.
    // Regression: the dedup guard must not swallow this re-resolve.
    await act(async () => {
      root.render(<Probe breakpoints="bootstrap" />);
    });
    // 1000px: bootstrap lg starts at 992
    expect(container.querySelector('[data-bp]').textContent).toBe('lg');
  });

  it('re-resolves when the observed element resizes (debounced)', async () => {
    const firer = makeResizeFirer();
    window.ResizeObserver = firer.Observer;
    stubMeasurement(700, 400);
    await act(async () => {
      root = createRoot(container);
      root.render(<Probe breakpoints="tailwind" />);
    });
    expect(container.querySelector('[data-bp]').textContent).toBe('sm'); // 700px: sm is 640–768

    vi.useFakeTimers();
    act(() => firer.fire(container.querySelector('[data-bp]'), 1100, 400));
    expect(container.querySelector('[data-bp]').textContent).toBe('sm'); // still debounced
    act(() => vi.advanceTimersByTime(120));
    expect(container.querySelector('[data-bp]').textContent).toBe('lg'); // 1100px: lg is 1024–1280
  });

  it('autoPreset rewrites the matching class on the element', async () => {
    const firer = makeResizeFirer();
    window.ResizeObserver = firer.Observer;
    stubMeasurement(500, 400);
    await act(async () => {
      root = createRoot(container);
      root.render(<AutoGridProbe />);
    });
    const el = container.querySelector('[data-grid]');
    expect(el.className).toContain('grid-cols-1');

    vi.useFakeTimers();
    act(() => firer.fire(el, 1300, 400));
    act(() => vi.advanceTimersByTime(120));
    expect(el.className).toContain('grid-cols-6');
    expect(el.className).not.toContain('grid-cols-1');
    expect(el.className).toContain('grid'); // anchor class untouched
  });

  it('watchWindow tracks window.innerWidth with no debounce by default', async () => {
    window.innerWidth = 1000;
    const renderedWidths = [];
    await act(async () => {
      root = createRoot(container);
      root.render(<WindowProbe onRender={(bp) => renderedWidths.push(bp.width)} />);
    });
    // First render already has the real viewport width (no 0-width flash).
    expect(renderedWidths[0]).toBe(1000);
    expect(container.querySelector('[data-bp]').textContent).toBe('md');

    await act(async () => {
      window.innerWidth = 1300;
      window.dispatchEvent(new Event('resize'));
    });
    expect(container.querySelector('[data-bp]').textContent).toBe('xl');
  });

  it('resolves semantic flags from breakpoint names (default mobile < md, desktop >= lg)', async () => {
    window.ResizeObserver = MockResizeObserver;
    const read = () => {
      const el = container.querySelector('[data-semantic]');
      return { mobile: el.dataset.mobile, tablet: el.dataset.tablet, desktop: el.dataset.desktop };
    };

    stubMeasurement(700, 400);
    await act(async () => {
      root = createRoot(container);
      root.render(<SemanticProbe />);
    });
    expect(read()).toEqual({ mobile: 'true', tablet: 'false', desktop: 'false' });

    stubMeasurement(800, 400);
    await act(async () => { root.unmount(); });
    root = createRoot(container);
    await act(async () => { root.render(<SemanticProbe />); });
    expect(read()).toEqual({ mobile: 'false', tablet: 'true', desktop: 'false' });

    stubMeasurement(1100, 400);
    await act(async () => { root.unmount(); });
    root = createRoot(container);
    await act(async () => { root.render(<SemanticProbe />); });
    expect(read()).toEqual({ mobile: 'false', tablet: 'false', desktop: 'true' });
  });

  it('accepts custom mobileBreakpoint / desktopBreakpoint thresholds', async () => {
    window.ResizeObserver = MockResizeObserver;
    stubMeasurement(700, 400);
    await act(async () => {
      root = createRoot(container);
      root.render(<SemanticProbe options={{ mobileBreakpoint: 'sm', desktopBreakpoint: 'xl' }} />);
    });
    expect(container.querySelector('[data-semantic]').dataset.mobile).toBe('false');
    expect(container.querySelector('[data-semantic]').dataset.tablet).toBe('true');
    expect(container.querySelector('[data-semantic]').dataset.desktop).toBe('false');
  });

  it('does not mutate the element className unless autoAdapt is opted in', async () => {
    window.ResizeObserver = MockResizeObserver;
    stubMeasurement(500, 400);
    await act(async () => {
      root = createRoot(container);
      root.render(<AutoAdaptProbe />);
    });
    // 500px Tailwind suggests grid-cols-1, but autoAdapt defaults to false.
    expect(container.querySelector('[data-adapt]').className).toBe('grid grid-cols-3');

    await act(async () => { root.unmount(); });
    root = createRoot(container);
    await act(async () => { root.render(<AutoAdaptProbe autoAdapt />); });
    expect(container.querySelector('[data-adapt]').className).toBe('grid grid-cols-1');
  });

  it('stays silent without debug and warns when autoPreset combines text and heading with debug', async () => {
    window.ResizeObserver = MockResizeObserver;
    stubMeasurement(500, 400);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    await act(async () => {
      root = createRoot(container);
      root.render(<Probe breakpoints="tailwind" options={{ autoPreset: ['text', 'heading'] }} />);
    });
    expect(warn).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();

    await act(async () => { root.unmount(); });
    root = createRoot(container);
    await act(async () => {
      root.render(<Probe breakpoints="tailwind" options={{ autoPreset: ['text', 'heading'], debug: true }} />);
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("'text' and 'heading'"));
    expect(log).toHaveBeenCalledWith(expect.stringContaining('[use-breakpoint]'));
  });

  it('only warns about an unknown responsive preset when debug is enabled', async () => {
    window.ResizeObserver = MockResizeObserver;
    stubMeasurement(500, 400);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    function UnknownPresetProbe({ options }) {
      const bp = useBreakpoint({ autoAdapt: false, ...options });
      bp.responsive('definitely-not-a-preset');
      return <div ref={bp.ref} />;
    }

    await act(async () => {
      root = createRoot(container);
      root.render(<UnknownPresetProbe options={{}} />);
    });
    expect(warn).not.toHaveBeenCalled();

    await act(async () => { root.unmount(); });
    root = createRoot(container);
    await act(async () => {
      root.render(<UnknownPresetProbe options={{ debug: true }} />);
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Unknown preset'));
    expect(log).toHaveBeenCalled();
  });

  it('keeps the .d.ts declarations in sync with runtime exports', () => {
    const dts = readFileSync(`${process.cwd()}/src/lib/useBreakpoint.d.ts`, 'utf8');
    const declared = new Set(
      [...dts.matchAll(/export declare (?:function|const) (\w+)/g)].map((m) => m[1]),
    );
    const runtime = new Set(Object.keys(api).filter((key) => key !== 'default'));
    expect(runtime).toEqual(declared);
  });

  it('calls onResize with the latest callback when options change in the same render', async () => {
    window.ResizeObserver = MockResizeObserver;
    stubMeasurement(500, 400);
    const calls = [];
    function CallbackProbe({ framework, onResize }) {
      const bp = useBreakpoint({ framework, onResize });
      return <div ref={bp.ref} />;
    }
    await act(async () => {
      root = createRoot(container);
      root.render(<CallbackProbe framework="tailwind" onResize={() => calls.push('first')} />);
    });
    calls.length = 0;
    await act(async () => {
      root.render(<CallbackProbe framework="bootstrap" onResize={() => calls.push('second')} />);
    });
    expect(calls).toEqual(['second']);
  });

  it('processes the new element once when the ref swaps alongside an option change', async () => {
    window.ResizeObserver = MockResizeObserver;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
      const width = this.dataset.step === '1' ? 900 : 500;
      return { width, height: 400, top: 0, left: 0, right: width, bottom: 400, x: 0, y: 0, toJSON() {} };
    });
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      paddingLeft: '0px', paddingRight: '0px', paddingTop: '0px', paddingBottom: '0px',
      borderLeftWidth: '0px', borderRightWidth: '0px', borderTopWidth: '0px', borderBottomWidth: '0px',
    });
    const calls = [];
    function SwapProbe({ step, framework }) {
      const bp = useBreakpoint({ framework, onResize: (info) => calls.push(info.width) });
      return <div key={step} ref={bp.ref} data-step={step} />;
    }
    await act(async () => {
      root = createRoot(container);
      root.render(<SwapProbe step={0} framework="tailwind" />);
    });
    calls.length = 0;
    await act(async () => {
      root.render(<SwapProbe step={1} framework="bootstrap" />);
    });
    expect(calls).toEqual([900]);
  });

  it('keeps semantic flags false at zero width and warns on unknown breakpoint names', async () => {
    window.ResizeObserver = MockResizeObserver;
    stubMeasurement(0, 0);
    await act(async () => {
      root = createRoot(container);
      root.render(<SemanticProbe options={{ mobileBreakpoint: 'xs' }} />);
    });
    let el = container.querySelector('[data-semantic]');
    expect(el.dataset.mobile).toBe('false');
    expect(el.dataset.tablet).toBe('false');
    expect(el.dataset.desktop).toBe('false');

    await act(async () => { root.unmount(); });
    stubMeasurement(700, 400);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    root = createRoot(container);
    await act(async () => {
      root.render(<SemanticProbe options={{ mobileBreakpoint: 'unknown', debug: true }} />);
    });
    el = container.querySelector('[data-semantic]');
    expect(el.dataset.mobile).toBe('true');
    expect(el.dataset.tablet).toBe('false');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('mobileBreakpoint'));
  });

  it('uses resolved thresholds in range helpers for custom breakpoint maps', async () => {
    window.ResizeObserver = MockResizeObserver;
    stubMeasurement(500, 400);
    function RangeProbe() {
      const bp = useBreakpoint({ breakpoints: { compact: 0, wide: 900 } });
      return (
        <div
          ref={bp.ref}
          data-above-md={String(bp.isAbove('md'))}
          data-below-md={String(bp.isBelow('md'))}
        />
      );
    }
    await act(async () => {
      root = createRoot(container);
      root.render(<RangeProbe />);
    });
    const el = container.querySelector('[data-above-md]');
    expect(el.dataset.aboveMd).toBe('false');
    expect(el.dataset.belowMd).toBe('true');
  });

  it('uses the 0 server snapshot during hydration for watchWindow and then updates', async () => {
    const prevWidth = window.innerWidth;
    const prevHeight = window.innerHeight;
    window.innerWidth = 1000;
    window.innerHeight = 500;
    function HydrationProbe() {
      const bp = useBreakpoint({ watchWindow: true });
      return <div data-hydrate>{`${bp.width}|${bp.breakpoint}`}</div>;
    }
    const html = renderToString(<HydrationProbe />);
    expect(html).toContain('0|xs');
    container.innerHTML = html;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => {
      root = hydrateRoot(container, <HydrationProbe />);
    });
    const text = container.textContent;
    const errors = error.mock.calls;
    window.innerWidth = prevWidth;
    window.innerHeight = prevHeight;
    expect(errors).toEqual([]);
    expect(text).toBe('1000|md');
  });
});
