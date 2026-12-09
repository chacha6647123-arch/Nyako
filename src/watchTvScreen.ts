/**
 * Tiny looping "show" painted on the TV the cat lifts overhead in watch-together mode.
 * Shared by the 2D canvas engine and the 3D engine (as a CanvasTexture).
 * Draws a `sw` x `sh` picture centred on the current origin; `t` is seconds.
 */
export function drawWatchTvScreen(
  ctx: CanvasRenderingContext2D,
  sw: number,
  sh: number,
  t: number,
): void {
  const u = sh / 49; // design height
  const sky = ctx.createLinearGradient(0, -sh / 2, 0, sh / 2);
  sky.addColorStop(0, '#7cc4ff');
  sky.addColorStop(0.62, '#ffd9b0');
  sky.addColorStop(1, '#ffb38a');
  ctx.fillStyle = sky;
  ctx.fillRect(-sw / 2, -sh / 2, sw, sh);
  // Sun
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath();
  ctx.arc(sw * 0.26, -sh * 0.16, 7 * u, 0, Math.PI * 2);
  ctx.fill();
  // Drifting clouds
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  for (let i = 0; i < 2; i++) {
    const span = sw + 30 * u;
    const cx = ((t * (7 + i * 4) * u + i * 53 * u) % span) - sw / 2 - 15 * u;
    const cy = -sh * (0.28 - i * 0.14);
    ctx.beginPath();
    ctx.ellipse(cx, cy, 9 * u, 3.6 * u, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 6 * u, cy - 2.4 * u, 6 * u, 3.4 * u, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Rolling hills
  ctx.fillStyle = '#6fbf73';
  ctx.beginPath();
  ctx.moveTo(-sw / 2, sh / 2);
  for (let x = -sw / 2; x <= sw / 2 + 1; x += 4 * u) {
    ctx.lineTo(x, sh * 0.24 + Math.sin((x / u) * 0.09 + t * 1.3) * 3.2 * u);
  }
  ctx.lineTo(sw / 2, sh / 2);
  ctx.closePath();
  ctx.fill();
  // A tiny hopping fish, the star of the show
  const fx = Math.sin(t * 0.8) * sw * 0.26;
  const fy = sh * 0.14 - Math.abs(Math.sin(t * 3.1)) * 9 * u;
  ctx.fillStyle = '#ff8a5c';
  ctx.beginPath();
  ctx.ellipse(fx, fy, 6.2 * u, 3.6 * u, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(fx - 5.4 * u, fy);
  ctx.lineTo(fx - 10.5 * u, fy - 3.8 * u);
  ctx.lineTo(fx - 10.5 * u, fy + 3.8 * u);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#1d2230';
  ctx.beginPath();
  ctx.arc(fx + 3 * u, fy - 0.8 * u, 0.9 * u, 0, Math.PI * 2);
  ctx.fill();
  // Progress bar
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.fillRect(-sw / 2 + 6 * u, sh / 2 - 6 * u, sw - 12 * u, 2 * u);
  ctx.fillStyle = '#ff5d73';
  ctx.fillRect(-sw / 2 + 6 * u, sh / 2 - 6 * u, (sw - 12 * u) * ((t * 0.02) % 1), 2 * u);
  // Glass glint
  ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.beginPath();
  ctx.moveTo(-sw / 2, -sh / 2);
  ctx.lineTo(-sw * 0.12, -sh / 2);
  ctx.lineTo(-sw * 0.34, sh / 2);
  ctx.lineTo(-sw / 2, sh / 2);
  ctx.closePath();
  ctx.fill();
}
