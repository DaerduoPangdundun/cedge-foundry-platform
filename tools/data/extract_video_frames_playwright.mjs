#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const DEFAULT_STEP_SECONDS = 1;
const DEFAULT_GROUP_SECONDS = 10;
const DEFAULT_QUALITY = 0.86;
const DEFAULT_SHEET_COLUMNS = 5;
const DEFAULT_FRAME_WIDTH = 1280;

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    if (arg === "--video" && next) {
      options.video = next;
      index += 1;
    } else if (arg === "--frames" && next) {
      options.framesDir = next;
      index += 1;
    } else if (arg === "--sheets" && next) {
      options.sheetsDir = next;
      index += 1;
    } else if (arg === "--prefix" && next) {
      options.prefix = next;
      index += 1;
    } else if (arg === "--step" && next) {
      options.stepSeconds = Number(next);
      index += 1;
    } else if (arg === "--group-seconds" && next) {
      options.groupSeconds = Number(next);
      index += 1;
    } else if (arg === "--frame-width" && next) {
      options.frameWidth = Number(next);
      index += 1;
    } else if (arg === "--quality" && next) {
      options.quality = Number(next);
      index += 1;
    } else if (arg === "--help") {
      options.help = true;
    }
  }
  return options;
}

function printHelp() {
  console.log(`Usage: node tools/data/extract_video_frames_playwright.mjs --video <mp4> --frames <dir> --sheets <dir> --prefix <name>

Options:
  --video <file>          Source video path.
  --frames <dir>         Output directory for one-second JPG frames.
  --sheets <dir>         Output directory for contact-sheet JPGs.
  --prefix <name>        File prefix, for example looplogic.
  --step <seconds>       Frame interval. Default: ${DEFAULT_STEP_SECONDS}
  --group-seconds <n>    Contact-sheet group size. Default: ${DEFAULT_GROUP_SECONDS}
  --frame-width <px>     Max frame width. Default: ${DEFAULT_FRAME_WIDTH}
  --quality <0-1>        JPEG quality. Default: ${DEFAULT_QUALITY}
`);
}

function requireString(value, name) {
  if (!value) throw new Error(`Missing required ${name}`);
  return value;
}

function requirePositiveNumber(value, fallback, name) {
  const number = Number(value ?? fallback);
  if (!Number.isFinite(number) || number <= 0) throw new Error(`${name} must be a positive number`);
  return number;
}

function secondLabel(second) {
  return String(Math.round(second)).padStart(4, "0");
}

function decodeDataUrl(dataUrl) {
  const match = /^data:image\/jpeg;base64,(.+)$/i.exec(dataUrl);
  if (!match) throw new Error("Expected a JPEG data URL");
  return Buffer.from(match[1], "base64");
}

async function launchBrowser() {
  const commonOptions = {
    headless: true,
    args: ["--allow-file-access-from-files"]
  };
  try {
    return await chromium.launch({ ...commonOptions, channel: "msedge" });
  } catch {
    return chromium.launch(commonOptions);
  }
}

export async function extractVideoFrames(options = {}) {
  const root = path.resolve(options.root ?? process.cwd());
  const videoPath = path.resolve(root, requireString(options.video, "--video"));
  const framesDir = path.resolve(root, requireString(options.framesDir, "--frames"));
  const sheetsDir = path.resolve(root, requireString(options.sheetsDir, "--sheets"));
  const prefix = requireString(options.prefix, "--prefix");
  const stepSeconds = requirePositiveNumber(options.stepSeconds, DEFAULT_STEP_SECONDS, "--step");
  const groupSeconds = requirePositiveNumber(options.groupSeconds, DEFAULT_GROUP_SECONDS, "--group-seconds");
  const frameWidth = requirePositiveNumber(options.frameWidth, DEFAULT_FRAME_WIDTH, "--frame-width");
  const quality = Math.max(0.1, Math.min(1, Number(options.quality ?? DEFAULT_QUALITY)));

  await mkdir(framesDir, { recursive: true });
  await mkdir(sheetsDir, { recursive: true });

  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(30000);
    const videoUrl = pathToFileURL(videoPath).href;
    const extractorHtmlPath = path.join(framesDir, `.${prefix}-extractor.html`);
    await writeFile(extractorHtmlPath, `
      <!doctype html>
      <html>
        <head><meta charset="utf-8"><title>Video frame extraction</title></head>
        <body style="margin:0;background:#111">
          <video id="source" src="${videoUrl}" preload="auto" muted playsinline></video>
          <canvas id="frame"></canvas>
          <canvas id="sheet"></canvas>
        </body>
      </html>
    `, "utf8");
    await page.goto(pathToFileURL(extractorHtmlPath).href, { waitUntil: "domcontentloaded" });
    const metadata = await page.evaluate(async ({ frameWidth }) => {
      const video = document.querySelector("#source");
      await new Promise((resolve, reject) => {
        if (video.readyState >= 1) {
          resolve();
          return;
        }
        const timeout = window.setTimeout(() => reject(new Error("video metadata timed out")), 30000);
        const cleanup = () => {
          window.clearTimeout(timeout);
          video.removeEventListener("loadedmetadata", onLoaded);
          video.removeEventListener("error", onError);
        };
        const onLoaded = () => {
          cleanup();
          resolve();
        };
        const onError = () => {
          cleanup();
          reject(new Error(video.error?.message || "video metadata failed to load"));
        };
        video.addEventListener("loadedmetadata", onLoaded, { once: true });
        video.addEventListener("error", onError, { once: true });
      });
      const scale = Math.min(1, frameWidth / video.videoWidth);
      return {
        duration: video.duration,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight,
        frameWidth: Math.max(1, Math.round(video.videoWidth * scale)),
        frameHeight: Math.max(1, Math.round(video.videoHeight * scale))
      };
    }, { frameWidth });
    if (!Number.isFinite(metadata.duration) || metadata.duration <= 0) {
      throw new Error("Video duration was unavailable; browser may not support this codec");
    }
    console.error(`Loaded ${path.basename(videoPath)}: ${Math.round(metadata.duration)}s ${metadata.videoWidth}x${metadata.videoHeight}`);

    const lastSecond = Math.floor(metadata.duration);
    const frameRecords = [];
    const frameDataUrls = new Map();
    for (let second = 0; second <= lastSecond; second += stepSeconds) {
      const roundedSecond = Math.round(second);
      const dataUrl = await page.evaluate(async ({ second, width, height, quality }) => {
        const video = document.querySelector("#source");
        const canvas = document.querySelector("#frame");
        const context = canvas.getContext("2d");
        canvas.width = width;
        canvas.height = height;
        await new Promise((resolve, reject) => {
          const target = Math.min(second, Math.max(0, video.duration - 0.05));
          if (Math.abs(video.currentTime - target) < 0.001 && video.readyState >= 2) {
            resolve();
            return;
          }
          const timeout = window.setTimeout(() => reject(new Error(`seek timeout at ${second}s`)), 10000);
          const done = () => {
            window.clearTimeout(timeout);
            resolve();
          };
          video.addEventListener("seeked", done, { once: true });
          video.addEventListener("error", () => reject(new Error(video.error?.message || `seek failed at ${second}s`)), { once: true });
          video.currentTime = target;
        });
        context.drawImage(video, 0, 0, width, height);
        return canvas.toDataURL("image/jpeg", quality);
      }, {
        second: roundedSecond,
        width: metadata.frameWidth,
        height: metadata.frameHeight,
        quality
      });
      const filename = `${prefix}_${secondLabel(roundedSecond)}s.jpg`;
      const absolutePath = path.join(framesDir, filename);
      await writeFile(absolutePath, decodeDataUrl(dataUrl));
      frameDataUrls.set(roundedSecond, dataUrl);
      frameRecords.push({
        second: roundedSecond,
        filename,
        relativePath: path.relative(root, absolutePath).replaceAll(path.sep, "/")
      });
      if (frameRecords.length === 1 || frameRecords.length % 25 === 0) {
        console.error(`Extracted ${frameRecords.length} frames through ${roundedSecond}s`);
      }
    }

    const sheetRecords = [];
    const groupFrameCount = Math.max(1, Math.round(groupSeconds / stepSeconds));
    for (let start = 0; start < frameRecords.length; start += groupFrameCount) {
      const group = frameRecords.slice(start, start + groupFrameCount);
      const startSecond = group[0].second;
      const endSecond = group[group.length - 1].second;
      const dataUrls = group.map((frame) => frameDataUrls.get(frame.second));
      const sheetDataUrl = await page.evaluate(async ({ dataUrls, columns, frameWidth, frameHeight, quality, labels }) => {
        const images = await Promise.all(dataUrls.map((dataUrl) => new Promise((resolve, reject) => {
          const image = new Image();
          image.onload = () => resolve(image);
          image.onerror = () => reject(new Error("failed to load sheet image"));
          image.src = dataUrl;
        })));
        const rows = Math.ceil(images.length / columns);
        const labelHeight = 28;
        const gap = 8;
        const thumbWidth = Math.round(frameWidth / columns) - gap;
        const thumbHeight = Math.round(thumbWidth * frameHeight / frameWidth);
        const canvas = document.querySelector("#sheet");
        const context = canvas.getContext("2d");
        canvas.width = columns * (thumbWidth + gap) + gap;
        canvas.height = rows * (thumbHeight + labelHeight + gap) + gap;
        context.fillStyle = "#f5f7fa";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.font = "13px system-ui, -apple-system, Segoe UI, sans-serif";
        context.textBaseline = "top";
        for (let index = 0; index < images.length; index += 1) {
          const column = index % columns;
          const row = Math.floor(index / columns);
          const x = gap + column * (thumbWidth + gap);
          const y = gap + row * (thumbHeight + labelHeight + gap);
          context.fillStyle = "#111827";
          context.fillText(labels[index], x, y);
          context.drawImage(images[index], x, y + labelHeight, thumbWidth, thumbHeight);
        }
        return canvas.toDataURL("image/jpeg", quality);
      }, {
        dataUrls,
        columns: DEFAULT_SHEET_COLUMNS,
        frameWidth: metadata.frameWidth,
        frameHeight: metadata.frameHeight,
        quality,
        labels: group.map((frame) => `${frame.second}s`)
      });
      const filename = `${prefix}_${secondLabel(startSecond)}-${secondLabel(endSecond)}s.jpg`;
      const absolutePath = path.join(sheetsDir, filename);
      await writeFile(absolutePath, decodeDataUrl(sheetDataUrl));
      sheetRecords.push({
        startSecond,
        endSecond,
        filename,
        relativePath: path.relative(root, absolutePath).replaceAll(path.sep, "/")
      });
    }

    const manifest = {
      generatedAt: new Date().toISOString(),
      video: path.relative(root, videoPath).replaceAll(path.sep, "/"),
      duration: metadata.duration,
      frameCount: frameRecords.length,
      sheetCount: sheetRecords.length,
      frameWidth: metadata.frameWidth,
      frameHeight: metadata.frameHeight,
      frames: frameRecords,
      sheets: sheetRecords
    };
    const frameManifestPath = path.join(framesDir, "manifest.json");
    const sheetManifestPath = path.join(sheetsDir, "manifest.json");
    await writeFile(frameManifestPath, JSON.stringify(manifest, null, 2), "utf8");
    await writeFile(sheetManifestPath, JSON.stringify(manifest, null, 2), "utf8");
    return {
      ...manifest,
      frameManifestPath,
      sheetManifestPath
    };
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
  } else {
    extractVideoFrames(options)
      .then((result) => console.log(JSON.stringify({
        video: result.video,
        duration: result.duration,
        frameCount: result.frameCount,
        sheetCount: result.sheetCount,
        frameManifestPath: result.frameManifestPath,
        sheetManifestPath: result.sheetManifestPath
      }, null, 2)))
      .catch((error) => {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
      });
  }
}
