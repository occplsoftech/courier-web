// See README.md. Writes sheet.png from the page open in Chrome on port 9378.
import { writeFileSync } from 'fs';
const pages = await (await fetch('http://127.0.0.1:9378/json')).json();
const ws = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
const png = await new Promise((resolve, reject) => {
  ws.onmessage = (e) => { const { result } = JSON.parse(e.data); result.exceptionDetails ? reject(result.exceptionDetails) : resolve(result.result.value); };
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'renderSheet(10)', returnByValue: true } }));
});
writeFileSync('sheet.png', Buffer.from(png.split(',')[1], 'base64'));
ws.close();
