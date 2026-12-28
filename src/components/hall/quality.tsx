'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { publishReport } from './control';
import type { Quality } from './types';

export interface GpuInfo {
  /** False when the browser cannot give us a WebGL 2 context at all. */
  webgl: boolean;
  maxTextureSize: number;
  renderer: string;
  /** A CPU rasteriser (SwiftShader, llvmpipe, WARP): never worth the photographic hall. */
  software: boolean;
  /** A GPU that shares system memory: start on the medium tier. */
  integrated: boolean;
  /** Handheld phone or coarse-pointer small screen (stricter VRAM, fill-rate, and shader budget). */
  mobile: boolean;
}

let cached: GpuInfo | null = null;
let cachedMobile: boolean | null = null;

/** Detect handheld/mobile devices so iPhones ("Apple GPU") and phones never receive desktop high-tier budgets. */
export function isMobileDevice(): boolean {
  if (cachedMobile !== null) return cachedMobile;
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const uaMobile = /android|iphone|ipod|blackberry|iemobile|opera mini|mobile/i.test(ua);
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const shortSide = Math.min(window.screen?.width || window.innerWidth, window.screen?.height || window.innerHeight);
  cachedMobile = uaMobile || (coarse && shortSide <= 900);
  return cachedMobile;
}

/** Ask a throwaway context what the GPU is; the context is released straight away. */
export function probeGpu(): GpuInfo {
  if (cached) return cached;
  const mobile = isMobileDevice();
  const none: GpuInfo = { webgl: false, maxTextureSize: 0, renderer: '', software: false, integrated: true, mobile };
  if (typeof document === 'undefined') return none;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false });
    if (!gl) {
      cached = none;
      return none;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const software = /swiftshader|llvmpipe|softpipe|basic render|software|warp/i.test(renderer);
    // Mobile Safari reports "Apple GPU" just like desktops—never treat handhelds as discrete desktop GPUs.
    const discrete = !mobile && /(rtx|gtx|geforce|quadro|radeon (rx|pro)|\brx ?\d{3,4}|arc\(tm\)|\barc a\d|apple m\d|apple gpu)/i.test(renderer);
    cached = { webgl: true, maxTextureSize, renderer, software, integrated: !discrete, mobile };
  } catch {
    cached = none;
  }
  return cached;
}

const STORE_KEY = 'hall.quality.v2';

/** The tier this device settled on last time, so that a slow machine does not re-measure on every visit. */
export function rememberedQuality(mobile = false): Quality | null {
  try {
    const value = window.localStorage.getItem(STORE_KEY);
    if (value !== 'high' && value !== 'medium' && value !== 'low') return null;
    // Never let a stale high-tier preference overload mobile VRAM/thermals.
    return mobile && value === 'high' ? 'medium' : value;
  } catch {
    return null;
  }
}

export function rememberQuality(tier: Quality): void {
  try {
    window.localStorage.setItem(STORE_KEY, tier);
  } catch {
    // Private mode: the tier is simply measured again next time.
  }
}

export function initialQuality(gpu: GpuInfo): Quality {
  if (!gpu.webgl || gpu.software) return 'low';
  const cores = navigator.hardwareConcurrency ?? 8;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  if (cores <= 2 || memory <= 2 || gpu.maxTextureSize < 4096) return 'low';
  const remembered = rememberedQuality(gpu.mobile);
  if (remembered) return remembered;
  // Mobile Safari often caps hardwareConcurrency to 4, so gate mobile straight-to-low on RAM/GPU rather than core count.
  if (gpu.mobile) return memory <= 3 ? 'low' : 'medium';
  return gpu.integrated || memory <= 4 || cores <= 4 ? 'medium' : 'high';
}

/** Device pixel ratio cap of a tier: the frame-rate governor scales down from here. */
export function tierDpr(tier: Quality, mobile = false): number {
  const device = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
  if (tier === 'low') return Math.min(device, 1);
  if (tier === 'medium') return Math.min(device, mobile ? 1.25 : 1.5);
  return Math.min(device, mobile ? 1.35 : 2);
}

const WARM_UP_MS = 4500;
const WINDOW_MS = 2000;
const SLOW_FPS = 24;
const MIN_SCALE = 0.65;

interface GovernorProps {
  tier: Quality;
  mobile?: boolean;
  /** A tier forced from outside (the lab page): measure, but never change anything. */
  locked: boolean;
  /** Called when the tier cannot hold the frame rate even at reduced resolution. */
  onTooSlow: () => void;
}

/**
 * Measures the real frame time and keeps the hall near 30 frames a second: first by rendering
 * fewer pixels, then by asking for the next tier down. Publishes the measured rate.
 */
export function FrameGovernor({ tier, mobile = false, locked, onTooSlow }: GovernorProps) {
  const setDpr = useThree((s) => s.setDpr);
  const state = useRef({ start: 0, windowStart: 0, frames: 0, last: 0, slow: 0, scale: 1 });

  useEffect(() => {
    const now = performance.now();
    state.current = { start: now, windowStart: now, frames: 0, last: now, slow: 0, scale: 1 };
    setDpr(tierDpr(tier, mobile));
    publishReport({ scale: 1, quality: tier });
  }, [tier, mobile, setDpr]);

  useFrame(() => {
    const s = state.current;
    const now = performance.now();
    const gap = now - s.last;
    s.last = now;
    // A hidden tab or a shader-compile hitch is not a frame rate: start the window again.
    if (gap > 400) {
      s.windowStart = now;
      s.frames = 0;
      return;
    }
    s.frames += 1;
    const elapsed = now - s.windowStart;
    if (elapsed < WINDOW_MS) return;
    const fps = (s.frames * 1000) / elapsed;
    s.windowStart = now;
    s.frames = 0;
    publishReport({ fps: Math.round(fps * 10) / 10 });
    if (locked || now - s.start < WARM_UP_MS) return;
    s.slow = fps < SLOW_FPS ? s.slow + 1 : 0;
    if (s.slow < 2) return;
    s.slow = 0;
    if (s.scale > MIN_SCALE + 0.01) {
      s.scale = Math.max(MIN_SCALE, s.scale - 0.15);
      setDpr(tierDpr(tier, mobile) * s.scale);
      publishReport({ scale: s.scale });
    } else {
      onTooSlow();
    }
  });
  return null;
}
