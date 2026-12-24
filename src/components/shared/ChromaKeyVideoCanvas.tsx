import React, { useEffect, useRef, useState } from 'react';
import type { ChromaKeyConfig } from '../../types/stagex';
import {
  CHROMA_KEY_FRAGMENT_SHADER,
  CHROMA_KEY_VERTEX_SHADER,
  evaluateChromaKeyPixel,
  normalizeChromaKeyConfig,
  parseHexColorToRgb,
  resolveChromaThresholds,
  rgbToYCbCr,
} from '../../utils/chromaKey';
import { subscribeUnthrottledInterval } from '../../utils/unthrottledTicker';

interface ChromaKeyVideoCanvasProps {
  src: string;
  chromaKey?: ChromaKeyConfig;
  videoRef?: React.MutableRefObject<HTMLVideoElement | null>;
  className?: string;
  muted?: boolean;
  autoPlay?: boolean;
  loop?: boolean;
  playsInline?: boolean;
  preload?: 'none' | 'metadata' | 'auto';
  width?: number;
  height?: number;
  playbackRate?: number;
  onEnded?: () => void;
  onError?: () => void;
  onLoadedMetadata?: React.ReactEventHandler<HTMLVideoElement>;
  testId?: string;
}

interface WebGlPipeline {
  gl: WebGLRenderingContext;
  program: WebGLProgram;
  texture: WebGLTexture;
  positionBuffer: WebGLBuffer;
  texCoordBuffer: WebGLBuffer;
  uKeyColor: WebGLUniformLocation | null;
  uKeyCbCr: WebGLUniformLocation | null;
  uSimilarity: WebGLUniformLocation | null;
  uSmoothness: WebGLUniformLocation | null;
  uSpill: WebGLUniformLocation | null;
  uEnabled: WebGLUniformLocation | null;
}

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function initWebGlPipeline(canvas: HTMLCanvasElement): WebGlPipeline | null {
  const gl = canvas.getContext('webgl', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance',
  });
  if (!gl) return null;

  const vert = compileShader(gl, gl.VERTEX_SHADER, CHROMA_KEY_VERTEX_SHADER);
  const frag = compileShader(gl, gl.FRAGMENT_SHADER, CHROMA_KEY_FRAGMENT_SHADER);
  if (!vert || !frag) {
    if (vert) gl.deleteShader(vert);
    if (frag) gl.deleteShader(frag);
    return null;
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vert);
    gl.deleteShader(frag);
    return null;
  }
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  gl.deleteShader(vert);
  gl.deleteShader(frag);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  const positionBuffer = gl.createBuffer();
  const texCoordBuffer = gl.createBuffer();
  const texture = gl.createTexture();
  if (!positionBuffer || !texCoordBuffer || !texture) {
    gl.deleteProgram(program);
    return null;
  }

  gl.useProgram(program);

  gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW,
  );
  const aPosition = gl.getAttribLocation(program, 'a_position');
  gl.enableVertexAttribArray(aPosition);
  gl.vertexAttribPointer(aPosition, 2, gl.FLOAT, false, 0, 0);

  gl.bindBuffer(gl.ARRAY_BUFFER, texCoordBuffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([0, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0]),
    gl.STATIC_DRAW,
  );
  const aTexCoord = gl.getAttribLocation(program, 'a_texCoord');
  gl.enableVertexAttribArray(aTexCoord);
  gl.vertexAttribPointer(aTexCoord, 2, gl.FLOAT, false, 0, 0);

  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  const uVideo = gl.getUniformLocation(program, 'u_video');
  if (uVideo) gl.uniform1i(uVideo, 0);

  return {
    gl,
    program,
    texture,
    positionBuffer,
    texCoordBuffer,
    uKeyColor: gl.getUniformLocation(program, 'u_keyColor'),
    uKeyCbCr: gl.getUniformLocation(program, 'u_keyCbCr'),
    uSimilarity: gl.getUniformLocation(program, 'u_similarity'),
    uSmoothness: gl.getUniformLocation(program, 'u_smoothness'),
    uSpill: gl.getUniformLocation(program, 'u_spill'),
    uEnabled: gl.getUniformLocation(program, 'u_enabled'),
  };
}

/**
 * Hardware-accelerated 60fps WebGL Chroma Key video renderer for OBS & Director Preview.
 * - Keeps the native <video> element alive so its audio track plays undisturbed.
 * - Uses YCbCr chroma keying + smooth edge feathering + green/blue spill suppression.
 * - Automatically falls back to Canvas2D if WebGL is unavailable, or raw <video> if
 *   chromaKey.enabled is false or an external host lacks CORS headers.
 */
export const ChromaKeyVideoCanvas: React.FC<ChromaKeyVideoCanvasProps> = ({
  src,
  chromaKey,
  videoRef: externalVideoRef,
  className = 'h-full w-full object-cover',
  muted = false,
  autoPlay = false,
  loop = false,
  playsInline = true,
  preload = 'auto',
  width = 1920,
  height = 1080,
  playbackRate,
  onEnded,
  onError,
  onLoadedMetadata,
  testId = 'chroma-key-video',
}) => {
  const internalVideoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [corsFallback, setCorsFallback] = useState(false);

  const normalized = normalizeChromaKeyConfig(chromaKey);
  const configRef = useRef<ChromaKeyConfig>(normalized);
  configRef.current = normalized;

  // Reset CORS fallback when source URL changes
  useEffect(() => {
    setCorsFallback(false);
  }, [src]);

  useEffect(() => {
    const video = internalVideoRef.current;
    if (!video) return;
    const rate =
      typeof playbackRate === 'number' && Number.isFinite(playbackRate) && playbackRate > 0
        ? Math.max(0.0625, Math.min(8, playbackRate))
        : 1;
    if (Math.abs(video.playbackRate - rate) >= 0.01) {
      try {
        video.playbackRate = rate;
      } catch {
        // ignore unsupported browser playbackRate bounds
      }
    }
  }, [playbackRate, src]);

  const setVideoNode = (node: HTMLVideoElement | null) => {
    internalVideoRef.current = node;
    if (node && typeof playbackRate === 'number' && Number.isFinite(playbackRate) && playbackRate > 0) {
      try {
        node.playbackRate = Math.max(0.0625, Math.min(8, playbackRate));
      } catch {
        // ignore
      }
    }
    if (externalVideoRef) {
      externalVideoRef.current = node;
    }
  };

  const shouldUseChromaPipeline = normalized.enabled && !corsFallback && Boolean(src);

  useEffect(() => {
    if (!shouldUseChromaPipeline) return undefined;
    const video = internalVideoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return undefined;

    let disposed = false;
    let rafId = 0;
    let vfcId = 0;
    let cancelFallbackPump: (() => void) | null = null;
    let lastRenderedAtMs = 0;
    const videoWithRvfc = video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
      cancelVideoFrameCallback?: (id: number) => void;
    };

    const webgl = initWebGlPipeline(canvas);
    let ctx2d: CanvasRenderingContext2D | null = null;
    if (!webgl) {
      ctx2d = canvas.getContext('2d', { willReadFrequently: true });
    }

    const cancelPendingLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (vfcId && typeof videoWithRvfc.cancelVideoFrameCallback === 'function') {
        videoWithRvfc.cancelVideoFrameCallback(vfcId);
        vfcId = 0;
      }
      if (cancelFallbackPump) {
        cancelFallbackPump();
        cancelFallbackPump = null;
      }
    };

    const isOverlayMode =
      (typeof document !== 'undefined' &&
        document.documentElement.dataset.overlayMode === 'true') ||
      (typeof window !== 'undefined' &&
        new URLSearchParams(window.location.search).get('overlay') === 'true');
    const isSoftwareFallback = !webgl && Boolean(ctx2d);
    const minFrameIntervalMs =
      isSoftwareFallback && isOverlayMode ? 66 : isSoftwareFallback ? 42 : isOverlayMode ? 33 : 0;

    const ensureFallbackPump = () => {
      if (cancelFallbackPump || disposed || video.paused || video.ended) return;
      const pumpIntervalMs =
        isSoftwareFallback && isOverlayMode ? 66 : isSoftwareFallback ? 42 : isOverlayMode ? 33 : 16;
      const pumpThresholdMs =
        isSoftwareFallback && isOverlayMode ? 64 : isSoftwareFallback ? 40 : isOverlayMode ? 32 : 28;
      cancelFallbackPump = subscribeUnthrottledInterval(() => {
        if (disposed || video.paused || video.ended) {
          if (cancelFallbackPump) {
            cancelFallbackPump();
            cancelFallbackPump = null;
          }
          return;
        }
        // Only pump when rVFC / rAF is suspended due to OBS window occlusion behind the game
        if (performance.now() - lastRenderedAtMs >= pumpThresholdMs) {
          renderFrame(false);
        }
      }, pumpIntervalMs);
    };

    const scheduleNextFrame = () => {
      if (disposed || video.paused || video.ended) return;
      ensureFallbackPump();
      if (typeof videoWithRvfc.requestVideoFrameCallback === 'function') {
        vfcId = videoWithRvfc.requestVideoFrameCallback(() => {
          vfcId = 0;
          renderFrame(true);
        });
      } else {
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          renderFrame(true);
        });
      }
    };

    const renderFrame = (continueLoop = false) => {
      if (disposed) return;
      const nowPerf = performance.now();
      if (minFrameIntervalMs > 0 && lastRenderedAtMs > 0 && nowPerf - lastRenderedAtMs < minFrameIntervalMs) {
        if (continueLoop) {
          scheduleNextFrame();
        }
        return;
      }
      lastRenderedAtMs = nowPerf;
      if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        const maxW =
          isSoftwareFallback && isOverlayMode
            ? Math.min(width, 160)
            : isSoftwareFallback
            ? Math.min(width, 320)
            : isOverlayMode
            ? Math.min(width, 640)
            : width;
        const maxH =
          isSoftwareFallback && isOverlayMode
            ? Math.min(height, 90)
            : isSoftwareFallback
            ? Math.min(height, 180)
            : isOverlayMode
            ? Math.min(height, 360)
            : height;
        const targetW = Math.max(1, Math.min(maxW, video.videoWidth || maxW));
        const targetH = Math.max(1, Math.min(maxH, video.videoHeight || maxH));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const cfg = configRef.current;
        const keyRgb = parseHexColorToRgb(cfg.keyColor);
        const [, keyCb, keyCr] = rgbToYCbCr(keyRgb[0], keyRgb[1], keyRgb[2]);
        const { similarityRadius, smoothnessRange, spillStrength } = resolveChromaThresholds(cfg);

        try {
          if (webgl) {
            const { gl } = webgl;
            gl.viewport(0, 0, canvas.width, canvas.height);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.useProgram(webgl.program);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, webgl.texture);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);

            if (webgl.uKeyColor) {
              gl.uniform3f(webgl.uKeyColor, keyRgb[0], keyRgb[1], keyRgb[2]);
            }
            if (webgl.uKeyCbCr) {
              gl.uniform2f(webgl.uKeyCbCr, keyCb, keyCr);
            }
            if (webgl.uSimilarity) gl.uniform1f(webgl.uSimilarity, similarityRadius);
            if (webgl.uSmoothness) gl.uniform1f(webgl.uSmoothness, smoothnessRange);
            if (webgl.uSpill) gl.uniform1f(webgl.uSpill, spillStrength);
            if (webgl.uEnabled) gl.uniform1f(webgl.uEnabled, cfg.enabled ? 1.0 : 0.0);

            gl.drawArrays(gl.TRIANGLES, 0, 6);
          } else if (ctx2d) {
            ctx2d.clearRect(0, 0, canvas.width, canvas.height);
            ctx2d.drawImage(video, 0, 0, canvas.width, canvas.height);
            const imgData = ctx2d.getImageData(0, 0, canvas.width, canvas.height);
            const data = imgData.data;
            for (let i = 0; i < data.length; i += 4) {
              const out = evaluateChromaKeyPixel(
                data[i] / 255,
                data[i + 1] / 255,
                data[i + 2] / 255,
                cfg,
              );
              data[i] = Math.round(out.r * 255);
              data[i + 1] = Math.round(out.g * 255);
              data[i + 2] = Math.round(out.b * 255);
              data[i + 3] = Math.round(out.a * 255);
            }
            ctx2d.putImageData(imgData, 0, 0);
          }
        } catch (err) {
          // Cross-origin video without Access-Control-Allow-Origin cannot be sampled into WebGL/Canvas2D.
          // Fall back gracefully to direct <video> rendering so broadcast playback never goes blank.
          if (err instanceof DOMException && err.name === 'SecurityError') {
            setCorsFallback(true);
            return;
          }
        }
      }

      if (continueLoop) {
        scheduleNextFrame();
      }
    };

    const drawSingleFrame = () => {
      if (!disposed) {
        renderFrame(!video.paused && !video.ended);
      }
    };

    const handlePlayStart = () => {
      if (disposed) return;
      cancelPendingLoop();
      renderFrame(true);
    };

    const handlePlayStop = () => {
      cancelPendingLoop();
    };

    video.addEventListener('loadeddata', drawSingleFrame);
    video.addEventListener('seeked', drawSingleFrame);
    video.addEventListener('play', handlePlayStart);
    video.addEventListener('playing', handlePlayStart);
    video.addEventListener('pause', handlePlayStop);
    video.addEventListener('ended', handlePlayStop);

    if (!video.paused && !video.ended) {
      renderFrame(true);
    } else if (video.readyState >= 2) {
      renderFrame(false);
    }

    return () => {
      disposed = true;
      video.removeEventListener('loadeddata', drawSingleFrame);
      video.removeEventListener('seeked', drawSingleFrame);
      video.removeEventListener('play', handlePlayStart);
      video.removeEventListener('playing', handlePlayStart);
      video.removeEventListener('pause', handlePlayStop);
      video.removeEventListener('ended', handlePlayStop);
      cancelPendingLoop();
      if (webgl) {
        const { gl } = webgl;
        gl.deleteTexture(webgl.texture);
        gl.deleteBuffer(webgl.positionBuffer);
        gl.deleteBuffer(webgl.texCoordBuffer);
        gl.deleteProgram(webgl.program);
      }
    };
  }, [shouldUseChromaPipeline, src, width, height]);

  return (
    <div
      data-testid={testId}
      data-chroma-enabled={String(shouldUseChromaPipeline)}
      data-chroma-color={normalized.keyColor}
      className="relative h-full w-full overflow-hidden bg-transparent"
    >
      <video
        ref={setVideoNode}
        src={src}
        crossOrigin={shouldUseChromaPipeline ? 'anonymous' : undefined}
        muted={muted}
        autoPlay={autoPlay}
        loop={loop}
        playsInline={playsInline}
        preload={preload}
        onEnded={onEnded}
        onError={onError}
        onLoadedMetadata={onLoadedMetadata}
        className={
          shouldUseChromaPipeline
            ? 'pointer-events-none absolute top-0 left-0 h-[1px] w-[1px] opacity-0'
            : className
        }
      />
      {shouldUseChromaPipeline && (
        <canvas
          ref={canvasRef}
          data-testid={`${testId}-canvas`}
          width={width}
          height={height}
          className={`${className} bg-transparent`}
        />
      )}
    </div>
  );
};
