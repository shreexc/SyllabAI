"use client";

export interface PlayerStoryboard {
  title: string;
  learningObjectives: string[];
  scenes: Array<{
    id: string;
    type: string;
    title: string;
    narration: string;
    caption: string;
    durationSeconds: number;
    visualElements: Array<{ type: string; label: string; value: string }>;
    sourceSections: string[];
  }>;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

function buildAnimationHtml(storyboard: PlayerStoryboard): string {
  const data = JSON.stringify(storyboard)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(storyboard.title)}</title>
<style>
:root{font-family:Georgia,"Times New Roman",serif;background:#09111f;color:#e9edf5}*{box-sizing:border-box}body{margin:0;min-height:100vh;background:radial-gradient(circle at 75% 0%,#1a2940 0,transparent 35%),#09111f}main{width:min(900px,100%);margin:auto;padding:clamp(20px,5vw,64px)}h1{font-size:clamp(25px,5vw,42px);margin:0 0 8px}#scene-title{color:#8de1c2;font:700 14px sans-serif;text-transform:uppercase}#caption{color:#aab4c8;font:16px/1.5 sans-serif;min-height:48px}#stage{margin:24px 0;padding:clamp(16px,4vw,36px);border:1px solid #31435e;background:#13243a;border-radius:8px}svg{display:block;width:100%;height:auto;min-height:180px}.shape{fill:#1d3348;stroke:#8de1c2;stroke-width:1.5}.label{fill:#e9edf5;font:12px sans-serif;text-anchor:middle}#narration{max-width:680px;margin:18px auto 0;text-align:center;color:#e9edf5;font:15px/1.6 sans-serif}#track{height:6px;background:#263248;border-radius:99px;overflow:hidden}#progress{height:100%;width:0;background:#8de1c2}#controls{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}button{border:1px solid #34445e;border-radius:7px;padding:10px 15px;background:#17263c;color:#e9edf5;cursor:pointer;font:13px sans-serif}button:hover{border-color:#8de1c2}button:disabled{opacity:.5;cursor:not-allowed}#counter,#source{color:#aab4c8;font:12px sans-serif;margin-top:12px}@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important;transition:none!important}}
</style></head><body><main>
<h1 id="title"></h1><div id="scene-title"></div><p id="caption"></p><section id="stage"><svg viewBox="0 0 640 180" role="img" aria-label="Animation visual"></svg><p id="narration"></p></section>
<div id="track" role="progressbar" aria-label="Animation progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div id="progress"></div></div>
<div id="controls"><button id="previous" type="button">Previous</button><button id="play" type="button">Play</button><button id="next" type="button">Next</button><button id="restart" type="button">Restart</button></div><div id="counter"></div><div id="source"></div>
</main><script>
const storyboard=${data};const scenes=storyboard.scenes;let index=0,playing=false,elapsed=0,timer=null,progressTimer=null,startedAt=0;const $=id=>document.getElementById(id);const title=$("title"),sceneTitle=$("scene-title"),caption=$("caption"),narration=$("narration"),svg=document.querySelector("svg"),progress=$("progress"),track=$("track"),counter=$("counter"),source=$("source");
function stopSpeech(){if("speechSynthesis"in window)window.speechSynthesis.cancel()}function updateProgress(){const scene=scenes[index],value=Math.min(100,scene?elapsed/scene.durationSeconds*100:0);progress.style.width=value+"%";track.setAttribute("aria-valuenow",String(Math.round(value)))}
function draw(){const scene=scenes[index];if(!scene)return;stopSpeech();title.textContent=storyboard.title;sceneTitle.textContent=scene.title;caption.textContent=scene.caption;narration.textContent=scene.narration;counter.textContent="Scene "+(index+1)+" of "+scenes.length+" · "+scene.durationSeconds+" seconds";source.textContent=scene.sourceSections.join(" · ");svg.replaceChildren();scene.visualElements.slice(0,8).forEach((item,i)=>{const group=document.createElementNS("http://www.w3.org/2000/svg","g"),rect=document.createElementNS("http://www.w3.org/2000/svg","rect"),text=document.createElementNS("http://www.w3.org/2000/svg","text"),x=35+(i%4)*150,y=35+Math.floor(i/4)*70;rect.setAttribute("x",x);rect.setAttribute("y",y);rect.setAttribute("width",125);rect.setAttribute("height",42);rect.setAttribute("rx",8);rect.setAttribute("class","shape");text.setAttribute("x",x+62.5);text.setAttribute("y",y+25);text.setAttribute("class","label");text.textContent=item.value.slice(0,22);group.append(rect,text);svg.append(group)});elapsed=0;updateProgress();$("play").textContent="Play";$("previous").disabled=index===0;$("next").disabled=index===scenes.length-1}
function pause(){playing=false;clearTimeout(timer);clearInterval(progressTimer);stopSpeech();$("play").textContent="Play"}function play(){if(playing)return;playing=true;startedAt=Date.now();$("play").textContent="Pause";if("speechSynthesis"in window){const utterance=new SpeechSynthesisUtterance(scenes[index].narration);utterance.rate=.95;window.speechSynthesis.speak(utterance)}progressTimer=setInterval(()=>{elapsed=(Date.now()-startedAt)/1000;updateProgress()},100);timer=setTimeout(()=>{elapsed=scenes[index].durationSeconds;updateProgress();if(index<scenes.length-1){index++;draw();play()}else pause()},scenes[index].durationSeconds*1000)}
$("play").onclick=()=>playing?pause():play();$("previous").onclick=()=>{pause();index=Math.max(0,index-1);draw()};$("next").onclick=()=>{pause();index=Math.min(scenes.length-1,index+1);draw()};$("restart").onclick=()=>{pause();index=0;draw()};window.addEventListener("beforeunload",pause);draw();
</script></body></html>`;
}

export function AnimationDownload({ storyboard }: { storyboard: PlayerStoryboard }) {
  const html = buildAnimationHtml(storyboard);

  function openFile() {
    const tab = window.open();
    if (!tab) return;
    tab.document.open();
    tab.document.write(html);
    tab.document.close();
  }

  function downloadFile() {
    const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "syllabai-animation.html";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="animation-export" aria-label="Standalone animation export">
      <div>
        <p>ANIMATION EXPORT</p>
        <h2>{storyboard.title}</h2>
        <span>Standalone HTML with scene controls and narration</span>
      </div>
      <div className="animation-export-actions">
        <button type="button" onClick={openFile}>Open player</button>
        <button type="button" onClick={downloadFile}>Download HTML</button>
      </div>
    </section>
  );
}