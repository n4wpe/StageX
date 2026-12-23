import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';

const ROOT_DIR = import.meta.dirname;

function copyIconsDirectoryPlugin(): Plugin {
  const iconsDir = path.resolve(ROOT_DIR, 'icons');
  return {
    name: 'stagex-copy-icons',
    configureServer(server) {
      server.middlewares.use('/icons', (req, res, next) => {
        const cleanReqPath = (req.url || '/').split('?')[0].replace(/^\/+/, '');
        const resolved = path.resolve(iconsDir, cleanReqPath);
        if (!resolved.startsWith(iconsDir)) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }
        if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
          if (resolved.endsWith('.svg')) {
            res.setHeader('Content-Type', 'image/svg+xml');
          }
          fs.createReadStream(resolved).pipe(res);
          return;
        }
        next();
      });
    },
    closeBundle() {
      const destDir = path.resolve(ROOT_DIR, 'dist', 'icons');
      if (fs.existsSync(iconsDir)) {
        fs.mkdirSync(destDir, { recursive: true });
        fs.cpSync(iconsDir, destDir, { recursive: true });
      }
    },
  };
}

function serveFontsFallbackPlugin(): Plugin {
  const publicFontsDir = path.resolve(ROOT_DIR, 'public', 'fonts');
  const rootFontsDir = path.resolve(ROOT_DIR, 'fonts');
  return {
    name: 'stagex-serve-fonts',
    configureServer(server) {
      server.middlewares.use('/fonts', (req, res, next) => {
        const cleanReqPath = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, '');
        for (const baseDir of [publicFontsDir, rootFontsDir]) {
          const resolved = path.resolve(baseDir, cleanReqPath);
          if (!resolved.startsWith(baseDir)) continue;
          if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
            const lower = resolved.toLowerCase();
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
            if (lower.endsWith('.otf')) res.setHeader('Content-Type', 'font/otf');
            else if (lower.endsWith('.ttf')) res.setHeader('Content-Type', 'font/ttf');
            else if (lower.endsWith('.woff2')) res.setHeader('Content-Type', 'font/woff2');
            else if (lower.endsWith('.woff')) res.setHeader('Content-Type', 'font/woff');
            fs.createReadStream(resolved).pipe(res);
            return;
          }
        }
        next();
      });
    },
    closeBundle() {
      const destDir = path.resolve(ROOT_DIR, 'dist', 'fonts');
      if (fs.existsSync(rootFontsDir)) {
        fs.mkdirSync(destDir, { recursive: true });
        fs.cpSync(rootFontsDir, destDir, { recursive: true });
      }
    },
  };
}

function serveRootBghudPlugin(): Plugin {
  const bghudDir = path.resolve(ROOT_DIR, 'bghud');
  return {
    name: 'stagex-serve-bghud',
    configureServer(server) {
      server.middlewares.use('/bghud', (req, res, next) => {
        const cleanReqPath = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, '');
        const resolved = path.resolve(bghudDir, cleanReqPath);
        if (!resolved.startsWith(bghudDir)) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }
        if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
          const lower = resolved.toLowerCase();
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
          if (lower.endsWith('.png')) res.setHeader('Content-Type', 'image/png');
          else if (lower.endsWith('.webp')) res.setHeader('Content-Type', 'image/webp');
          else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
            res.setHeader('Content-Type', 'image/jpeg');
          } else if (lower.endsWith('.svg')) {
            res.setHeader('Content-Type', 'image/svg+xml');
          }
          fs.createReadStream(resolved).pipe(res);
          return;
        }
        next();
      });
    },
    closeBundle() {
      const destDir = path.resolve(ROOT_DIR, 'dist', 'bghud');
      if (fs.existsSync(bghudDir)) {
        fs.mkdirSync(destDir, { recursive: true });
        fs.cpSync(bghudDir, destDir, { recursive: true });
      }
    },
  };
}

function serveRootCsgoMapScreenshotsPlugin(): Plugin {
  const csgoScreenshotsDir = path.resolve(ROOT_DIR, 'csgomapscreenshots');
  return {
    name: 'stagex-serve-csgo-map-screenshots',
    configureServer(server) {
      server.middlewares.use('/csgomapscreenshots', (req, res, next) => {
        const cleanReqPath = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, '');
        const resolved = path.resolve(csgoScreenshotsDir, cleanReqPath);
        if (!resolved.startsWith(csgoScreenshotsDir)) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }
        if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
          const lower = resolved.toLowerCase();
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
          if (lower.endsWith('.webp')) res.setHeader('Content-Type', 'image/webp');
          else if (lower.endsWith('.png')) res.setHeader('Content-Type', 'image/png');
          else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
            res.setHeader('Content-Type', 'image/jpeg');
          } else if (lower.endsWith('.svg')) {
            res.setHeader('Content-Type', 'image/svg+xml');
          }
          fs.createReadStream(resolved).pipe(res);
          return;
        }
        next();
      });
    },
    closeBundle() {
      const destDir = path.resolve(ROOT_DIR, 'dist', 'csgomapscreenshots');
      if (fs.existsSync(csgoScreenshotsDir)) {
        fs.mkdirSync(destDir, { recursive: true });
        fs.cpSync(csgoScreenshotsDir, destDir, { recursive: true });
      }
    },
  };
}

function serveRootScenebgPlugin(): Plugin {
  const ROOT_STATIC_ASSETS: Array<{ urlPath: string; filename: string; contentType: string }> = [
    { urlPath: '/scenebg.png', filename: 'scenebg.png', contentType: 'image/png' },
    { urlPath: '/blinded.svg', filename: 'blinded.svg', contentType: 'image/svg+xml' },
    { urlPath: '/nothing.png', filename: 'nothing.png', contentType: 'image/png' },
  ];
  const resolveRootAsset = (filename: string) => {
    const rootPath = path.resolve(ROOT_DIR, filename);
    const publicPath = path.resolve(ROOT_DIR, 'public', filename);
    if (fs.existsSync(rootPath) && fs.statSync(rootPath).isFile()) {
      return rootPath;
    }
    if (fs.existsSync(publicPath) && fs.statSync(publicPath).isFile()) {
      return publicPath;
    }
    return null;
  };
  return {
    name: 'stagex-serve-scenebg',
    configureServer(server) {
      for (const asset of ROOT_STATIC_ASSETS) {
        server.middlewares.use(asset.urlPath, (_req, res, next) => {
          const candidate = resolveRootAsset(asset.filename);
          if (candidate) {
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
            res.setHeader('Content-Type', asset.contentType);
            fs.createReadStream(candidate).pipe(res);
            return;
          }
          next();
        });
      }
    },
    closeBundle() {
      const destDir = path.resolve(ROOT_DIR, 'dist');
      fs.mkdirSync(destDir, { recursive: true });
      for (const asset of ROOT_STATIC_ASSETS) {
        const candidate = resolveRootAsset(asset.filename);
        if (candidate) {
          const destFile = path.join(destDir, asset.filename);
          fs.copyFileSync(candidate, destFile);
        }
      }
    },
  };
}

function serveRootUploadsPlugin(): Plugin {
  const uploadsDir = path.resolve(ROOT_DIR, 'uploads');
  const legacyPublicUploadsDir = path.resolve(ROOT_DIR, 'public', 'uploads');
  return {
    name: 'stagex-serve-uploads',
    configureServer(server) {
      server.middlewares.use('/uploads', (req, res, next) => {
        const rawPath = (req.url || '/').split('?')[0];
        let decodedPath = rawPath;
        try {
          decodedPath = decodeURIComponent(rawPath);
        } catch {
          res.statusCode = 400;
          res.end('Bad Request');
          return;
        }
        const cleanReqPath = decodedPath.replace(/^\/+/, '');
        const parts = cleanReqPath.split('/');
        const isAllowedSubdir =
          parts.length === 2 &&
          (parts[0] === 'avatars' || parts[0] === 'audio' || parts[0] === 'video') &&
          Boolean(parts[1]);
        const isSafeSingleFile = parts.length === 1 && Boolean(parts[0]);
        if (
          !cleanReqPath ||
          cleanReqPath.includes('..') ||
          cleanReqPath.includes('\\') ||
          (!isSafeSingleFile && !isAllowedSubdir)
        ) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }
        for (const baseDir of [uploadsDir, legacyPublicUploadsDir]) {
          const resolved = path.resolve(baseDir, cleanReqPath);
          if (!resolved.startsWith(`${baseDir}${path.sep}`)) continue;
          if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
            const lower = resolved.toLowerCase();
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
            res.setHeader('Accept-Ranges', 'bytes');
            if (lower.endsWith('.ttf')) res.setHeader('Content-Type', 'font/ttf');
            else if (lower.endsWith('.otf')) res.setHeader('Content-Type', 'font/otf');
            else if (lower.endsWith('.woff2')) res.setHeader('Content-Type', 'font/woff2');
            else if (lower.endsWith('.woff')) res.setHeader('Content-Type', 'font/woff');
            fs.createReadStream(resolved).pipe(res);
            return;
          }
        }
        // Graceful fallback for stale /uploads/audio/timeout01..03-*.mp3 URLs
        if (parts.length === 2 && parts[0] === 'audio') {
          const timeoutMatch = /^timeout0([123])(?:[-_.\s].*)?\.mp3$/i.exec(parts[1]);
          if (timeoutMatch) {
            const base = `timeout0${timeoutMatch[1]}`;
            const candidates = [
              path.resolve(ROOT_DIR, `${base}.MP3`),
              path.resolve(ROOT_DIR, `${base}.mp3`),
              path.resolve(ROOT_DIR, 'public', `${base}.mp3`),
              path.resolve(ROOT_DIR, 'public', `${base}.MP3`),
            ];
            for (const candidate of candidates) {
              if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
                res.setHeader('Access-Control-Allow-Origin', '*');
                res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
                res.setHeader('Accept-Ranges', 'bytes');
                res.setHeader('Content-Type', 'audio/mpeg');
                fs.createReadStream(candidate).pipe(res);
                return;
              }
            }
          }
        }
        next();
      });
    },
  };
}

function serveRootStingerMediaPlugin(): Plugin {
  const MEDIA_FILES: Record<string, { filenames: string[]; outFilename: string; contentType: string }> = {
    '/stinger.mp3': { filenames: ['stinger.mp3'], outFilename: 'stinger.mp3', contentType: 'audio/mpeg' },
    '/timeout01.mp3': { filenames: ['timeout01.MP3', 'timeout01.mp3'], outFilename: 'timeout01.mp3', contentType: 'audio/mpeg' },
    '/timeout02.mp3': { filenames: ['timeout02.MP3', 'timeout02.mp3'], outFilename: 'timeout02.mp3', contentType: 'audio/mpeg' },
    '/timeout03.mp3': { filenames: ['timeout03.MP3', 'timeout03.mp3'], outFilename: 'timeout03.mp3', contentType: 'audio/mpeg' },
    '/timeout01.MP3': { filenames: ['timeout01.MP3', 'timeout01.mp3'], outFilename: 'timeout01.mp3', contentType: 'audio/mpeg' },
    '/timeout02.MP3': { filenames: ['timeout02.MP3', 'timeout02.mp3'], outFilename: 'timeout02.mp3', contentType: 'audio/mpeg' },
    '/timeout03.MP3': { filenames: ['timeout03.MP3', 'timeout03.mp3'], outFilename: 'timeout03.mp3', contentType: 'audio/mpeg' },
    '/GAMEON.mp4': { filenames: ['GAMEON.mp4'], outFilename: 'GAMEON.mp4', contentType: 'video/mp4' },
    '/firevfx.mp4': { filenames: ['firevfx.mp4'], outFilename: 'firevfx.mp4', contentType: 'video/mp4' },
    '/fire.mp4': { filenames: ['fire.mp4'], outFilename: 'fire.mp4', contentType: 'video/mp4' },
    '/smoke.mp4': { filenames: ['smoke.mp4'], outFilename: 'smoke.mp4', contentType: 'video/mp4' },
  };

  const resolveMediaFile = (filenames: string[]): string | null => {
    const candidates: string[] = [];
    for (const filename of filenames) {
      candidates.push(path.resolve(ROOT_DIR, filename));
    }
    for (const filename of filenames) {
      candidates.push(path.resolve(ROOT_DIR, 'public', filename));
    }
    for (const filename of filenames) {
      candidates.push(path.resolve(ROOT_DIR, 'uploads', filename));
    }
    for (const candidate of candidates) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    }
    return null;
  };

  return {
    name: 'stagex-serve-stinger-media',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const cleanPath = (req.url || '/').split('?')[0];
        const entry = MEDIA_FILES[cleanPath];
        if (!entry) {
          next();
          return;
        }
        const filePath = resolveMediaFile(entry.filenames);
        if (!filePath) {
          next();
          return;
        }

        const stat = fs.statSync(filePath);
        const fileSize = stat.size;
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Content-Type', entry.contentType);

        if (req.method === 'HEAD') {
          res.statusCode = 200;
          res.setHeader('Content-Length', String(fileSize));
          res.end();
          return;
        }

        const rangeHeader = req.headers.range;
        if (rangeHeader && fileSize > 0) {
          const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
          if (match) {
            const start = match[1] ? Number.parseInt(match[1], 10) : 0;
            const end = match[2] ? Math.min(fileSize - 1, Number.parseInt(match[2], 10)) : fileSize - 1;
            if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= fileSize) {
              res.statusCode = 416;
              res.setHeader('Content-Range', `bytes */${fileSize}`);
              res.end();
              return;
            }
            res.statusCode = 206;
            res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
            res.setHeader('Content-Length', String(end - start + 1));
            fs.createReadStream(filePath, { start, end }).pipe(res);
            return;
          }
        }

        res.statusCode = 200;
        res.setHeader('Content-Length', String(fileSize));
        fs.createReadStream(filePath).pipe(res);
      });
    },
    closeBundle() {
      const destDir = path.resolve(ROOT_DIR, 'dist');
      fs.mkdirSync(destDir, { recursive: true });
      for (const entry of Object.values(MEDIA_FILES)) {
        const candidate = resolveMediaFile(entry.filenames);
        if (candidate) {
          const destFile = path.join(destDir, entry.outFilename);
          if (!fs.existsSync(destFile)) {
            fs.copyFileSync(candidate, destFile);
          }
        }
      }
    },
  };
}

export default defineConfig(() => {
  return {
    assetsInclude: ['**/*.m4a'],
    plugins: [
      react(),
      tailwindcss(),
      copyIconsDirectoryPlugin(),
      serveFontsFallbackPlugin(),
      serveRootBghudPlugin(),
      serveRootCsgoMapScreenshotsPlugin(),
      serveRootScenebgPlugin(),
      serveRootStingerMediaPlugin(),
      serveRootUploadsPlugin(),
    ],
    resolve: {
      alias: {
        '@': ROOT_DIR,
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true' ? { clientPort: 443 } : false,
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
