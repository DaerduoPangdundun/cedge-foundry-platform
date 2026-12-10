/** The existing cad-scene.v1 XY display contract; no 3D projection is inferred. */
export type CadMatrix = [number, number, number, number, number, number];

export function cadMultiplyMatrix(l: CadMatrix, r: CadMatrix): CadMatrix {
  return [
    l[0] * r[0] + l[2] * r[1], l[1] * r[0] + l[3] * r[1],
    l[0] * r[2] + l[2] * r[3], l[1] * r[2] + l[3] * r[3],
    l[0] * r[4] + l[2] * r[5] + l[4], l[1] * r[4] + l[3] * r[5] + l[5]
  ];
}

export function cadInsertMatrices(p: unknown[], base: [number, number], parent: CadMatrix): CadMatrix[] {
  const x = Number(p[2]), y = Number(p[3]), sx = Number(p[4] ?? 1), sy = Number(p[5] ?? 1);
  const rotation = Number(p[6]) || 0, rows = Math.max(Number(p[7]) || 1, 1), columns = Math.max(Number(p[8]) || 1, 1);
  const rs = Number(p[9]) || 0, cs = Number(p[10]) || 0, c = Math.cos(rotation), s = Math.sin(rotation);
  const result: CadMatrix[] = [];
  for (let row = 0; row < rows; row += 1)
    for (let column = 0; column < columns; column += 1)
      result.push(cadMultiplyMatrix(parent, cadMultiplyMatrix([
        c * sx, s * sx, -s * sy, c * sy,
        // Array offsets rotate in INSERT coordinates; block scaling applies
        // to the block body, not to row or column spacing.
        x + c * column * cs - s * row * rs,
        y + s * column * cs + c * row * rs
      ], [1, 0, 0, 1, -base[0], -base[1]])));
  return result;
}
