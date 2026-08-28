import { useEffect, useRef, useState } from "react";

import type { DistrictKind, ResourceKind, TownDistrict, TownResidentSample, TownSimulationSnapshot } from "../runtime/townSimulationTypes";

interface TownSandboxCanvasProps {
  readonly highlightObjectIds?: readonly string[];
  readonly snapshot: TownSimulationSnapshot;
}

interface CanvasSize {
  readonly width: number;
  readonly height: number;
}

type GlContext = WebGLRenderingContext | WebGL2RenderingContext;

interface WebGlScene {
  readonly gl: GlContext;
  readonly program: WebGLProgram;
  readonly positionBuffer: WebGLBuffer;
  readonly positionLocation: number;
  readonly colorLocation: WebGLUniformLocation;
  readonly resolutionLocation: WebGLUniformLocation;
  readonly startedAt: number;
  animationFrame: number;
  highlightObjectIds: readonly string[];
  size: CanvasSize;
  snapshot: TownSimulationSnapshot;
}

const WORLD_WIDTH = 1000;
const WORLD_HEIGHT = 700;
const RESOURCE_COLORS: Record<ResourceKind, RgbaColor> = {
  power: rgba(242, 184, 75, 1),
  water: rgba(63, 169, 198, 1),
  food: rgba(95, 166, 90, 1),
  labor: rgba(140, 121, 217, 1),
  budget: rgba(223, 123, 84, 1)
};

const DISTRICT_COLORS: Record<DistrictKind, RgbaColor> = {
  residential: rgba(220, 239, 207, 1),
  civic: rgba(230, 225, 251, 1),
  industry: rgba(228, 231, 234, 1),
  market: rgba(255, 225, 170, 1),
  utility: rgba(207, 232, 239, 1)
};

const RESIDENT_COLORS: Record<TownResidentSample["kind"], RgbaColor> = {
  child: rgba(93, 151, 214, 1),
  elder: rgba(151, 113, 190, 1),
  merchant: rgba(211, 139, 69, 1),
  patient: rgba(213, 91, 91, 1),
  planner: rgba(80, 131, 122, 1),
  worker: rgba(75, 132, 92, 1)
};

type RgbaColor = readonly [number, number, number, number];

export function TownSandboxCanvas({ highlightObjectIds = [], snapshot }: TownSandboxCanvasProps): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<WebGlScene | null>(null);
  const latestSnapshot = useRef(snapshot);
  const latestHighlightObjectIds = useRef(highlightObjectIds);
  const [rendererLabel, setRendererLabel] = useState("GPU");

  useEffect(() => {
    latestSnapshot.current = snapshot;
    latestHighlightObjectIds.current = highlightObjectIds;
    const scene = sceneRef.current;
    if (scene) {
      scene.snapshot = snapshot;
      scene.highlightObjectIds = highlightObjectIds;
    }
  }, [highlightObjectIds, snapshot]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const scene = createWebGlScene(canvas, latestSnapshot.current, latestHighlightObjectIds.current);
    if (!scene) {
      setRendererLabel("GPU unavailable");
      return;
    }

    sceneRef.current = scene;
    setRendererLabel(scene.gl instanceof WebGL2RenderingContext ? "WebGL2" : "WebGL");

    const observer = new ResizeObserver(() => {
      const size = canvasSize(canvas);
      if (size.width > 0 && size.height > 0) {
        scene.size = size;
        resizeCanvas(canvas, scene.gl, size);
      }
    });
    observer.observe(canvas);

    const render = (now: number) => {
      scene.snapshot = latestSnapshot.current;
      scene.highlightObjectIds = latestHighlightObjectIds.current;
      drawScene(scene, (now - scene.startedAt) / 1000);
      scene.animationFrame = requestAnimationFrame(render);
    };
    scene.animationFrame = requestAnimationFrame(render);

    return () => {
      observer.disconnect();
      cancelAnimationFrame(scene.animationFrame);
      sceneRef.current = null;
    };
  }, []);

  return (
    <div className="town-renderer-shell" data-renderer={rendererLabel}>
      <canvas ref={canvasRef} className="town-canvas" aria-label="小镇推演 GPU 画布" />
      <span className="renderer-badge">{rendererLabel}</span>
    </div>
  );
}

function createWebGlScene(
  canvas: HTMLCanvasElement,
  snapshot: TownSimulationSnapshot,
  highlightObjectIds: readonly string[]
): WebGlScene | null {
  const gl = createGpuContext(canvas);
  if (!gl) return null;

  const program = createProgram(gl);
  const positionBuffer = gl.createBuffer();
  if (!program || !positionBuffer) return null;

  const positionLocation = gl.getAttribLocation(program, "a_position");
  const colorLocation = gl.getUniformLocation(program, "u_color");
  const resolutionLocation = gl.getUniformLocation(program, "u_resolution");
  if (!colorLocation || !resolutionLocation) return null;

  const size = canvasSize(canvas);
  resizeCanvas(canvas, gl, size);

  gl.useProgram(program);
  gl.enableVertexAttribArray(positionLocation);
  gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
  gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  return {
    gl,
    program,
    positionBuffer,
    positionLocation,
    colorLocation,
    resolutionLocation,
    startedAt: performance.now(),
    animationFrame: 0,
    highlightObjectIds,
    size,
    snapshot
  };
}

function createGpuContext(canvas: HTMLCanvasElement): GlContext | null {
  const options: WebGLContextAttributes = {
    alpha: true,
    antialias: true,
    depth: false,
    stencil: false,
    powerPreference: "high-performance"
  };
  return canvas.getContext("webgl2", options) ?? canvas.getContext("webgl", options);
}

function createProgram(gl: GlContext): WebGLProgram | null {
  const vertexShader = compileShader(gl, gl.VERTEX_SHADER, `
    attribute vec2 a_position;
    uniform vec2 u_resolution;

    void main() {
      vec2 zeroToOne = a_position / u_resolution;
      vec2 clipSpace = zeroToOne * 2.0 - 1.0;
      gl_Position = vec4(clipSpace * vec2(1.0, -1.0), 0.0, 1.0);
    }
  `);
  const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, `
    precision mediump float;
    uniform vec4 u_color;

    void main() {
      gl_FragColor = u_color;
    }
  `);
  if (!vertexShader || !fragmentShader) return null;

  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn("WebGL program link failed", gl.getProgramInfoLog(program));
    return null;
  }
  return program;
}

function compileShader(gl: GlContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn("WebGL shader compile failed", gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function drawScene(scene: WebGlScene, animationSeconds: number): void {
  const { gl, size, snapshot } = scene;
  const viewport = createViewport(size);

  gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
  gl.clearColor(0.93, 0.96, 0.92, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(scene.program);
  gl.uniform2f(scene.resolutionLocation, size.width, size.height);
  gl.bindBuffer(gl.ARRAY_BUFFER, scene.positionBuffer);
  gl.vertexAttribPointer(scene.positionLocation, 2, gl.FLOAT, false, 0, 0);

  drawRect(scene, 0, 0, size.width, size.height, rgba(238, 245, 234, 1));
  drawRect(scene, 0, 0, size.width, size.height, rgba(248, 245, 235, 0.5));
  drawGrid(scene, viewport);
  drawRiver(scene, viewport);
  drawRoutes(scene, viewport, snapshot);
  drawDistricts(scene, viewport, snapshot);
  drawFacilities(scene, viewport, snapshot);
  drawResidents(scene, viewport, snapshot);
  drawPulses(scene, viewport, snapshot, animationSeconds);
  drawClock(scene, size, snapshot.simulatedHour);
}

function drawGrid(scene: WebGlScene, viewport: ReturnType<typeof createViewport>): void {
  for (let x = 0; x <= WORLD_WIDTH; x += 80) {
    drawLine(scene, viewport.mapX(x), viewport.mapY(0), viewport.mapX(x), viewport.mapY(WORLD_HEIGHT), 1, rgba(49, 68, 58, 0.11));
  }
  for (let y = 0; y <= WORLD_HEIGHT; y += 80) {
    drawLine(scene, viewport.mapX(0), viewport.mapY(y), viewport.mapX(WORLD_WIDTH), viewport.mapY(y), 1, rgba(49, 68, 58, 0.11));
  }
}

function drawRiver(scene: WebGlScene, viewport: ReturnType<typeof createViewport>): void {
  const points = sampleCubic(
    { x: viewport.mapX(18), y: viewport.mapY(650) },
    { x: viewport.mapX(250), y: viewport.mapY(620) },
    { x: viewport.mapX(560), y: viewport.mapY(710) },
    { x: viewport.mapX(980), y: viewport.mapY(610) },
    28
  );
  for (let index = 0; index < points.length - 1; index += 1) {
    drawLine(scene, points[index]!.x, points[index]!.y, points[index + 1]!.x, points[index + 1]!.y, 20 * viewport.scale, rgba(52, 124, 148, 0.3));
  }
}

function drawRoutes(scene: WebGlScene, viewport: ReturnType<typeof createViewport>, snapshot: TownSimulationSnapshot): void {
  for (const flow of snapshot.flows) {
    drawLine(scene, viewport.mapX(flow.from.x), viewport.mapY(flow.from.y), viewport.mapX(flow.to.x), viewport.mapY(flow.to.y), 8 * viewport.scale, rgba(72, 75, 68, 0.22));
  }
}

function drawDistricts(scene: WebGlScene, viewport: ReturnType<typeof createViewport>, snapshot: TownSimulationSnapshot): void {
  const highlighted = new Set(scene.highlightObjectIds);
  for (const district of snapshot.districts) {
    const x = viewport.mapX(district.x);
    const y = viewport.mapY(district.y);
    const width = district.width * viewport.scale;
    const height = district.height * viewport.scale;
    const isHighlighted = highlighted.has(district.id);
    drawRect(scene, x, y, width, height, DISTRICT_COLORS[district.kind]);
    if (isHighlighted) {
      drawRect(scene, x - 8 * viewport.scale, y - 8 * viewport.scale, width + 16 * viewport.scale, height + 16 * viewport.scale, rgba(47, 111, 72, 0.14));
    }
    drawStrokeRect(scene, x, y, width, height, district.stress > 0.72 ? 3 : 1.4, district.stress > 0.72 ? rgba(202, 70, 64, 0.2 + district.stress * 0.44) : rgba(62, 79, 68, 0.24));
    if (isHighlighted) {
      drawStrokeRect(scene, x - 5 * viewport.scale, y - 5 * viewport.scale, width + 10 * viewport.scale, height + 10 * viewport.scale, 4 * viewport.scale, rgba(47, 111, 72, 0.82));
    }
    drawGauge(scene, x + 14 * viewport.scale, y + height - 22 * viewport.scale, width - 28 * viewport.scale, district.health, rgba(79, 157, 105, 1));
    drawGauge(scene, x + 14 * viewport.scale, y + height - 10 * viewport.scale, width - 28 * viewport.scale, district.stress, rgba(215, 119, 82, 1));
  }
}

function drawFacilities(scene: WebGlScene, viewport: ReturnType<typeof createViewport>, snapshot: TownSimulationSnapshot): void {
  for (const facility of snapshot.facilities) {
    const x = viewport.mapX(facility.x);
    const y = viewport.mapY(facility.y);
    const radius = (12 + facility.load * 8) * viewport.scale;
    drawCircle(scene, x, y, radius + 6 * viewport.scale, rgba(255, 255, 255, 0.88), 28);
    drawCircle(scene, x, y, radius, facilityColor(facility.kind), 28);
  }
}

function drawResidents(scene: WebGlScene, viewport: ReturnType<typeof createViewport>, snapshot: TownSimulationSnapshot): void {
  const highlighted = new Set(scene.highlightObjectIds);
  const districtsById = new Map(snapshot.districts.map((district) => [district.id, district]));
  const residentsByDistrict = groupResidentsByDistrict(snapshot.residentSamples);
  for (const [districtId, residents] of residentsByDistrict) {
    const district = districtsById.get(districtId);
    if (!district) continue;
    residents.forEach((resident, index) => {
      const point = residentPointInDistrict(district, index, residents.length, viewport);
      const isHighlighted = highlighted.has(resident.id) || highlighted.has(resident.cohortId) || highlighted.has(resident.currentDistrictId);
      const radius = (isHighlighted ? 6 : 3.5) * viewport.scale;
      if (isHighlighted) {
        drawCircle(scene, point.x, point.y, radius + 5 * viewport.scale, rgba(255, 255, 255, 0.9), 20);
        drawCircle(scene, point.x, point.y, radius + 2.5 * viewport.scale, rgba(47, 111, 72, 0.82), 20);
      }
      drawCircle(scene, point.x, point.y, radius, residentColor(resident), 18);
    });
  }
}

function drawPulses(
  scene: WebGlScene,
  viewport: ReturnType<typeof createViewport>,
  snapshot: TownSimulationSnapshot,
  animationSeconds: number
): void {
  for (const flow of snapshot.flows) {
    const progress = (flow.progress + animationSeconds * (0.08 + flow.intensity * 0.08)) % 1;
    const x = viewport.mapX(flow.from.x + (flow.to.x - flow.from.x) * progress);
    const y = viewport.mapY(flow.from.y + (flow.to.y - flow.from.y) * progress);
    const radius = (5 + flow.intensity * 6) * viewport.scale;
    drawCircle(scene, x, y, radius + 2, rgba(255, 255, 255, 0.72), 24);
    drawCircle(scene, x, y, radius, RESOURCE_COLORS[flow.kind], 24);
  }
}

function groupResidentsByDistrict(residents: readonly TownResidentSample[]): ReadonlyMap<string, readonly TownResidentSample[]> {
  const groups = new Map<string, TownResidentSample[]>();
  for (const resident of residents) {
    const group = groups.get(resident.currentDistrictId) ?? [];
    group.push(resident);
    groups.set(resident.currentDistrictId, group);
  }
  return groups;
}

function residentPointInDistrict(
  district: TownDistrict,
  index: number,
  total: number,
  viewport: ReturnType<typeof createViewport>
): Point {
  const columns = Math.max(1, Math.ceil(Math.sqrt(total)));
  const rows = Math.max(1, Math.ceil(total / columns));
  const column = index % columns;
  const row = Math.floor(index / columns);
  const insetX = Math.min(26, district.width * 0.18);
  const insetY = Math.min(24, district.height * 0.22);
  const usableWidth = Math.max(1, district.width - insetX * 2);
  const usableHeight = Math.max(1, district.height - insetY * 2);
  const x = district.x + insetX + usableWidth * ((column + 0.5) / columns);
  const y = district.y + insetY + usableHeight * ((row + 0.5) / rows);
  return {
    x: viewport.mapX(x),
    y: viewport.mapY(y)
  };
}

function residentColor(resident: TownResidentSample): RgbaColor {
  const alpha = resident.routinePhase === "service" ? 1 : resident.routinePhase === "commute" ? 0.82 : 0.92;
  const color = RESIDENT_COLORS[resident.kind];
  return rgba(color[0] * 255, color[1] * 255, color[2] * 255, alpha);
}

function drawClock(scene: WebGlScene, size: CanvasSize, simulatedHour: number): void {
  const x = size.width - 132;
  drawRect(scene, x, 18, 104, 40, rgba(255, 255, 255, 0.82));
  const progress = (simulatedHour % 24) / 24;
  drawRect(scene, x + 12, 48, 80 * progress, 4, rgba(36, 53, 44, 0.82));
}

function drawGauge(scene: WebGlScene, x: number, y: number, width: number, value: number, color: RgbaColor): void {
  drawRect(scene, x, y, width, 5, rgba(35, 50, 43, 0.12));
  drawRect(scene, x, y, width * value, 5, color);
}

function drawStrokeRect(scene: WebGlScene, x: number, y: number, width: number, height: number, strokeWidth: number, color: RgbaColor): void {
  drawRect(scene, x, y, width, strokeWidth, color);
  drawRect(scene, x, y + height - strokeWidth, width, strokeWidth, color);
  drawRect(scene, x, y, strokeWidth, height, color);
  drawRect(scene, x + width - strokeWidth, y, strokeWidth, height, color);
}

function drawRect(scene: WebGlScene, x: number, y: number, width: number, height: number, color: RgbaColor): void {
  drawTriangles(scene, [
    x, y,
    x + width, y,
    x, y + height,
    x, y + height,
    x + width, y,
    x + width, y + height
  ], color);
}

function drawLine(scene: WebGlScene, x1: number, y1: number, x2: number, y2: number, width: number, color: RgbaColor): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.hypot(dx, dy) || 1;
  const nx = (-dy / length) * width / 2;
  const ny = (dx / length) * width / 2;
  drawTriangles(scene, [
    x1 - nx, y1 - ny,
    x1 + nx, y1 + ny,
    x2 - nx, y2 - ny,
    x2 - nx, y2 - ny,
    x1 + nx, y1 + ny,
    x2 + nx, y2 + ny
  ], color);
}

function drawCircle(scene: WebGlScene, x: number, y: number, radius: number, color: RgbaColor, segments: number): void {
  const vertices: number[] = [];
  for (let index = 0; index < segments; index += 1) {
    const start = (index / segments) * Math.PI * 2;
    const end = ((index + 1) / segments) * Math.PI * 2;
    vertices.push(
      x, y,
      x + Math.cos(start) * radius, y + Math.sin(start) * radius,
      x + Math.cos(end) * radius, y + Math.sin(end) * radius
    );
  }
  drawTriangles(scene, vertices, color);
}

function drawTriangles(scene: WebGlScene, vertices: readonly number[], color: RgbaColor): void {
  const { gl } = scene;
  gl.uniform4f(scene.colorLocation, color[0], color[1], color[2], color[3]);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STREAM_DRAW);
  gl.drawArrays(gl.TRIANGLES, 0, vertices.length / 2);
}

function createViewport(size: CanvasSize) {
  const padding = size.width < 720 ? 18 : 34;
  const scale = Math.min((size.width - padding * 2) / WORLD_WIDTH, (size.height - padding * 2) / WORLD_HEIGHT);
  const width = WORLD_WIDTH * scale;
  const height = WORLD_HEIGHT * scale;
  return {
    scale,
    mapX: (x: number) => (size.width - width) / 2 + x * scale,
    mapY: (y: number) => (size.height - height) / 2 + y * scale
  };
}

function sampleCubic(p0: Point, p1: Point, p2: Point, p3: Point, segments: number): Point[] {
  const points: Point[] = [];
  for (let index = 0; index <= segments; index += 1) {
    const t = index / segments;
    const mt = 1 - t;
    points.push({
      x: mt ** 3 * p0.x + 3 * mt ** 2 * t * p1.x + 3 * mt * t ** 2 * p2.x + t ** 3 * p3.x,
      y: mt ** 3 * p0.y + 3 * mt ** 2 * t * p1.y + 3 * mt * t ** 2 * p2.y + t ** 3 * p3.y
    });
  }
  return points;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

function facilityColor(kind: string): RgbaColor {
  switch (kind) {
    case "power":
      return rgba(241, 182, 76, 1);
    case "water":
      return rgba(66, 169, 199, 1);
    case "warehouse":
      return rgba(138, 180, 93, 1);
    case "clinic":
      return rgba(223, 111, 109, 1);
    case "market":
      return rgba(216, 137, 72, 1);
    default:
      return rgba(107, 123, 112, 1);
  }
}

function resizeCanvas(canvas: HTMLCanvasElement, gl: GlContext, size: CanvasSize): void {
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(1, Math.round(size.width * pixelRatio));
  const height = Math.max(1, Math.round(size.height * pixelRatio));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  gl.viewport(0, 0, width, height);
}

function canvasSize(canvas: HTMLCanvasElement): CanvasSize {
  const rect = canvas.getBoundingClientRect();
  return {
    width: rect.width,
    height: rect.height
  };
}

function rgba(red: number, green: number, blue: number, alpha: number): RgbaColor {
  return [red / 255, green / 255, blue / 255, alpha];
}
