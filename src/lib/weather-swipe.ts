export type WeatherPanel = 'today'|'weekly';
/** Only a deliberate horizontal swipe switches panels. No wraparound and no
 * changes for vertical gestures or short/diagonal movement. */
export function weatherPanelAfterSwipe(panel:WeatherPanel,dx:number,dy:number):WeatherPanel {
  if(!Number.isFinite(dx)||!Number.isFinite(dy)||Math.abs(dx)<55||Math.abs(dx)<Math.abs(dy)*1.5)return panel;
  return dx<0?'weekly':'today';
}
