/**
 * Glossy switched-off screen of the TV the cat lifts overhead in watch-together mode.
 * Shared by the 2D canvas engine and the 3D engine (as a CanvasTexture).
 * Draws a `sw` x `sh` picture centred on the current origin.
 */
export function drawWatchTvScreen(ctx: CanvasRenderingContext2D, sw: number, sh: number): void {
  ctx.fillStyle = '#050608';
  ctx.fillRect(-sw / 2, -sh / 2, sw, sh);
  // Diagonal glass glints: top-left and bottom-right corners
  ctx.fillStyle = 'rgba(255, 255, 255, 0.13)';
  const band = (x0: number, y0: number, dir: 1 | -1, offset: number, width: number) => {
    ctx.beginPath();
    ctx.moveTo(x0 + dir * offset, y0);
    ctx.lineTo(x0 + dir * (offset + width), y0);
    ctx.lineTo(x0, y0 + dir * (offset + width));
    ctx.lineTo(x0, y0 + dir * offset);
    ctx.closePath();
    ctx.fill();
  };
  const u = sh / 100;
  band(-sw / 2, -sh / 2, 1, 26 * u, 9 * u);
  band(-sw / 2, -sh / 2, 1, 42 * u, 16 * u);
  band(sw / 2, sh / 2, -1, 22 * u, 9 * u);
  band(sw / 2, sh / 2, -1, 38 * u, 16 * u);
}
