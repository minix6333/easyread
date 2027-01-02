/* 桌面精靈的舞台：一張透明的 WebGL 畫布，由下往上是影子、傳送門、觸手、角色、星球（工具）、星星和黏液。美式卡通的平塗：一個底色、一塊陰影、同一種粗細的深紫色線，沒有雜訊。
     const st = PR.Stage(canvas, { w, h, cx, cy })      cx、cy 是角色的中心（CSS 像素）
     st.theme({ c: [四個顏色], rim, drop }, 圖)          傳送門的顏色；給圖就用那張圖轉（匯入的角色素材），沒有就自己畫一個螺旋
     st.portal(開不開, "quiet" 沒有星爆 | "fast" 馬上關上)   st.gone()  等門完全關上（換地方之前）   st.orbs([{ id, icon, x, y, r, disc, delay }])   st.clear(按下的那一顆)     每一顆由一隻觸手從門裡遞出來
     st.cast({ 姿勢: {...} })   st.pose(名字, { hot })    角色的貼圖和姿勢（puppet.js 準備好的）
     st.lift(y)  往上跳進門裡（底下不夠放一圈工具時）      st.suck(進去還是出來)  被門吸進去／吐出來（回傳 Promise）
     st.look  st.shove  st.squash  st.hang  st.hover  st.press  st.point  st.burst(x, y, 幾顆, "star"|"drop"|"bubble"|"puff")  st.boom(x, y, 大小)
   角色貼在一片會彎的網格上，身體有彈簧——拖著走會甩、放下會壓扁再彈回來。沒有東西在動就不畫下一格。
   著色器開好之後先在背景全部編譯、各畫一次看不見的，第一次打開才不會頓。純函式在 PR.stageMath（tests/test_sprite_stage.cjs）。 */
(function (PR) {
  "use strict";
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, t) => a + (b - a) * t, TAU = Math.PI * 2;
  /* ---------- 算位置的（不碰畫面） ---------- */
  const M = PR.stageMath = {
    /* 一圈裡第 i 個放哪裡：以正上方為中心往兩邊排，最多展開 210 度 */
    spot(i, n, r, step) { const st = Math.min(step || 30, n > 1 ? 210 / (n - 1) : 0), a = ((270 - (st * (n - 1)) / 2 + st * i) * Math.PI) / 180; return [Math.cos(a) * r, Math.sin(a) * r]; },
    /* 星球出來的路：從門心一邊轉一邊往外；s 從 0 到 1（彈簧會稍微超過 1） */
    fly(tx, ty, s) { const r = Math.hypot(tx, ty), a = Math.atan2(ty, tx) - (1 - s) * (1 - s) * 1.5 * (tx < 0 ? 1 : -1); return [Math.cos(a) * r * s, Math.sin(a) * r * s]; },
    /* 彈簧一步：k 硬度、c 阻尼 */
    spring(x, v, to, k, c, dt) { for (let n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n; n--;) { v += ((to - x) * k - v * c) * h; x += v * h; } return [x, v]; },
    /* 手勢：滑到一顆工具時圖示做的小動作。t 0–1 → [轉幾度, 左右, 上下, 寬, 高] */
    gesture(kind, t) {
      const e = Math.sin(Math.PI * t), w = Math.sin(TAU * t), w2 = Math.sin(TAU * 2 * t) * (1 - t), out = 1 - Math.pow(1 - t, 3);
      switch (kind) {
        case "spin": return [out * 180, 0, 0, 1 + e * 0.08, 1 + e * 0.08];
        case "turn": return [out * 360, 0, 0, 1, 1];
        case "flip": return [0, 0, -e * 0.06, 1 - 2 * out, 1];
        case "scribble": return [w2 * 15, w2 * 0.1, Math.abs(w2) * -0.07, 1, 1];
        case "shout": return [w2 * 7, 0, 0, 1 + Math.abs(w2) * 0.16, 1 + Math.abs(w2) * 0.16];
        case "fling": return t < 0.45 ? [0, t * t * 6, -t * t * 6, 1, 1] : [0, -(1 - t) * (1 - t) * 3, (1 - t) * (1 - t) * 3, 1, 1];
        case "blink": return [0, 0, 0, 1 + e * 0.05, 1 - Math.pow(e, 6) * 0.86];
        case "poke": return [0, -e * 0.09, e * 0.09, 1, 1];
        case "jump": return [w * 5, 0, -e * 0.22, 1 - w * 0.07, 1 + w * 0.07];
        default: return [w2 * 11, 0, -e * 0.07, 1 + e * 0.1, 1 + e * 0.1];
      }
    },
  };
  const ACT = { again: "turn", globe: "spin", gear: "spin", timer: "spin", history: "turn", polish: "scribble", write: "scribble", wand: "scribble", say: "shout", explain: "shout", send: "fling", reply: "fling", look: "blink", hide: "blink", shot: "blink", pin: "poke", inbox: "poke", check: "jump", home: "jump", card: "flip", sheet: "jump", word: "flip", short: "scribble" };

  /* ---------- 著色器 ---------- */
  const HEAD = "#version 300 es\nprecision highp float;\n", INKV = "const vec3 INK=vec3(.169,.102,.310);const vec3 CRM=vec3(1.,.957,.863);";
  const QUAD = HEAD + "layout(location=0) in vec2 a;uniform vec4 uRect;uniform vec2 uView;out vec2 v;void main(){v=a;vec2 p=(uRect.xy+a*uRect.zw)/uView*2.-1.;gl_Position=vec4(p.x,-p.y,0,1);}";
  const FS = {
    /* 影子：地上一塊扁扁的深紫，不暈開 */
    shade: HEAD + INKV + "in vec2 v;out vec4 o;uniform float uA;void main(){vec2 q=v*2.-1.;float d=length(q),w=fwidth(d)+.02,a=smoothstep(1.,1.-w,d)*uA;o=vec4(INK*a,a);}",
    /* 傳送門。有圖：兩段旋轉輪流淡入淡出，往裡面捲。沒圖：四個顏色的螺旋，邊緣是一圈鼓鼓的泡 */
    gate: HEAD + INKV + `in vec2 v;out vec4 o;uniform float uT,uOpen,uOn;uniform sampler2D uTex;uniform vec3 uA,uB,uC,uD,uR;mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
    vec4 tex(vec2 p,float w){float r=length(p);vec2 q=rot(w*(1.15-r)*2.4)*p;q*=1.-.05*w*(1.-r);return texture(uTex,clamp(q*.5+.5,.002,.998));}
    void main(){vec2 p=(v*2.-1.)*1.3/max(uOpen,.001);float a=atan(p.y,p.x),wob=.032*sin(a*5.+uT*2.6)+.022*sin(a*3.-uT*1.9)+.012*sin(a*9.+uT*3.4);vec2 q=p/(1.+wob);float r=length(q),w=fwidth(r)*1.1;vec4 c;
      if(uOn>.5){float f1=fract(uT*.24),f2=fract(uT*.24+.5);q=rot(uT*.5)*q;c=mix(tex(q,f1*.9),tex(q,f2*.9),smoothstep(.25,.75,abs(f1*2.-1.)));}
      else{float s=fract(a/6.28318*3.+log(max(r,.03))*1.5-uT*.62),fw=fwidth(a/6.28318*3.+log(max(r,.03))*1.5)*1.2;fw=min(fw,.2);vec3 k=mix(uA,uB,smoothstep(.34-fw,.34+fw,s));k=mix(k,uC,smoothstep(.60-fw,.60+fw,s));k=mix(k,uD,smoothstep(.82-fw,.82+fw,s));k=mix(k,uA,smoothstep(1.-fw,1.,s));
        float core=.15+.02*sin(uT*6.);k=mix(uD,k,smoothstep(core+.07-w,core+.07+w,r));k=mix(CRM,k,smoothstep(core-w,core+w,r));float lip=.80+.035*abs(sin(a*6.5+uT*1.1));k=mix(k,INK,smoothstep(lip-.035-w,lip-.035+w,r));k=mix(k,uR,smoothstep(lip-w,lip+w,r));k=mix(k,mix(uR,vec3(1.),.5),smoothstep(w,-w,abs(r-.91)-.018)*step(-.2,-sin(a+.7)));
        k=mix(k,INK,smoothstep(.965-w,.965+w,r));float al=smoothstep(1.03+w,1.03-w,r);c=vec4(k*al,al);}
      o=c*smoothstep(0.,.1,uOpen);}`,
    /* 觸手：膚色、背面一條陰影、內側淺色帶吸盤、外線；根部從門的漩渦裡浮出來 */
    tent: HEAD + INKV + `in vec4 d;out vec4 o;uniform vec3 uS,uK,uB,uP;uniform float uF,uPx;void main(){float v=d.y*uF,w=d.z,e=(1.-abs(d.y))*w,aa=.75/uPx+.25;vec3 c=uS;c=mix(c,uK,step(v,-.54));if(v>.16){c=uB;float m=(fract(d.w)-.5)*max(4.5,w*1.12),r=length(vec2(m,(v-.58)*w));c=mix(c,uP,smoothstep(.25*w+aa,.25*w-aa,r));}c=mix(c,INK,smoothstep(2.3+aa,2.3-aa,e));float a=smoothstep(-aa,aa,e)*smoothstep(1.,w*1.5+4.,d.x);o=vec4(c*a,a);}`,
    /* 星球（一顆工具）：底色、右下一彎陰影、左上一道亮面、深紫外線。滑過去外面多一圈黃。uWob 是剛停下來時像果凍一樣的晃 */
    orb: HEAD + INKV + `in vec2 v;out vec4 o;uniform float uT,uS,uH,uOn,uDim,uWob,uG,uArc;uniform vec3 uCol,uDark,uLite;uniform sampler2D uIco;uniform vec4 uCell;uniform mat2 uM;uniform vec2 uOff;
    void main(){vec2 q=(v*2.-1.)*1.4;float a=atan(q.y,q.x),j=1.+uWob*(.10*sin(a*2.+uT*17.)+.05*sin(a*3.-uT*21.));float r=length(q)/j,w=fwidth(r)*1.1;vec4 c=vec4(0);
      float sh=length(q-vec2(.09,.15))/j;float s0=smoothstep(1.+w,1.-w,sh)*.26;c=vec4(INK*s0,s0);
      float ring=max(uH,uOn*.9);float R=1.+.15*ring,o1=smoothstep(R+.055+w,R+.055-w,r)*smoothstep(0.,.2,ring);c=mix(c,vec4(INK,1.),o1);c=mix(c,vec4(mix(vec3(1.,.847,.29),vec3(1.),.35*uH),1.),smoothstep(R-.02+w,R-.02-w,r)*smoothstep(0.,.2,ring));
      vec3 k=uCol;k=mix(k,uDark,smoothstep(.90-w,.90+w,length(q/j-vec2(-.17,-.20))));k=mix(k,uLite,smoothstep(w,-w,abs(r-.735)-.042)*smoothstep(.44,.40,abs(mod(a+2.25+3.14159,6.28318)-3.14159)));
      if(uArc>0.){float an=fract(atan(q.x,-q.y)/6.2832+1.),bd=smoothstep(w,-w,abs(r-.74)-.07);k=mix(k,uDark*.62,bd);k=mix(k,vec3(1.,.847,.29),bd*smoothstep(.006,-.006,an-uArc));}
      vec2 iu=(uM*(q-uOff)/.80)*.5+.5;float in_=step(0.,iu.x)*step(iu.x,1.)*step(0.,iu.y)*step(iu.y,1.);vec4 ic=texture(uIco,uCell.xy+clamp(iu,.004,.996)*uCell.zw)*in_;k=k*(1.-ic.a)+ic.rgb;k+=smoothstep(.13,.0,abs(iu.x+iu.y*.5-uG))*ic.a*.5;
      k=mix(k,INK,smoothstep(.915-w,.915+w,r));float al=smoothstep(1.+w,1.-w,r);c=mix(c,vec4(k,1.),al);k=mix(c.rgb,INK*c.a,(1.-uDim)*.42);o=vec4(k,c.a)*smoothstep(0.,.1,uS);}`,
    /* 0 星星、1 黏液、2 泡泡、3 一團煙、4 卡通星爆：全部平塗帶外線 */
    bit: HEAD + INKV + `in vec4 k;in vec2 ro;out vec4 o;void main(){vec2 q=gl_PointCoord*2.-1.;float c=cos(ro.x),s=sin(ro.x);q=mat2(c,-s,s,c)*q;float l=k.w-floor(k.w),t=floor(k.w),w=2.4/max(ro.y,4.),ln=min(.34,5.2/max(ro.y,8.));vec3 f=k.rgb;float d;
      if(t<.5){d=pow(pow(abs(q.x),.62)+pow(abs(q.y),.62),1.6129)-.94;d*=.62;}
      else if(t<1.5){q.y*=.84+.16*smoothstep(.2,-.9,q.x);d=length(q)*1.12-.94;}
      else if(t<2.5){d=length(q)-.94;float in_=smoothstep(-ln+w,-ln-w,d);float hl=smoothstep(w,-w,length(q-vec2(-.34,-.36))-.16);float a=smoothstep(w,-w,d)*(1.-in_)+hl;o=vec4(mix(INK,vec3(1.),hl)*min(a,1.),min(a,1.))*step(.06,l);return;}
      else if(t<3.5){float a=atan(q.y,q.x);d=length(q)-.80-.13*abs(sin(a*3.+.6));}
      else{float a=atan(q.y,q.x)/6.28318*11.,z=abs(fract(a)-.5)*2.;d=length(q)-mix(.56,.96,z)*(.9+.1*sin(a*2.));d*=.8;f=mix(f,CRM,smoothstep(w,-w,length(q)-.34));}
      vec3 z=f;if(t<1.5)z=mix(z,vec3(1.),smoothstep(w,-w,length(q-vec2(-.24,-.28))-.13)*step(.5,t));z=mix(z,INK,smoothstep(-ln-w,-ln+w,d));float a=smoothstep(w,-w,d);o=vec4(z*a,a);}`,
    /* 角色：貼圖＋站在門前時一圈奶油色的邊（跟後面的門分開）＋變身時整個變成一個顏色的剪影 */
    body: HEAD + INKV + `in vec2 v;in vec2 w;out vec4 o;uniform sampler2D uTex;uniform vec2 uTx;uniform float uA,uRim,uFlash,uCold;uniform vec3 uC;
      void main(){vec4 c=texture(uTex,v);if(uRim>.01){float m=0.;for(int i=0;i<12;i++){float a=float(i)*.5236;m=max(m,texture(uTex,v+vec2(cos(a),sin(a))*uTx*2.6).a);}float g=m*(1.-c.a)*uRim;c+=vec4(CRM*g,g);}
      float lum=dot(c.rgb,vec3(.3,.6,.1));c.rgb=mix(c.rgb,vec3(lum)*vec3(.78,.9,1.02),uCold);c.rgb=mix(c.rgb,uC*c.a,uFlash);o=c*uA;}`,
  };
  /* 身體是一根會彎的桿子：uP 是支點（腳底，或被抓住的地方），往外每一點照弧線轉過去 */
  const BODY_VS = HEAD + `layout(location=0) in vec2 a;uniform vec4 uRect,uUv;uniform vec2 uView,uP,uAt;uniform float uH,uLean,uBend,uSq,uWave,uT,uBulge,uSc;out vec2 v;out vec2 w;
    void main(){v=uUv.xy+a*uUv.zw;vec2 p=uRect.xy+a*uRect.zw;float sy=1.+uSq,sx=1./sqrt(max(.3,sy));float h=(uP.y-p.y)/uH,x=(p.x-uP.x)*sx*(1.+uBulge*sin(3.1416*clamp(h,0.,1.)));h*=sy;
      float b=uBend,t0=uLean,t=t0+b*h+uWave*sin(h*5.+uT*7.)*h*.5;vec2 s;if(abs(b)<.002)s=vec2(sin(t0)*h,cos(t0)*h)*uH;else s=vec2(cos(t0)-cos(t0+b*h),sin(t0+b*h)-sin(t0))/b*uH;vec2 n=vec2(cos(t),sin(t));vec2 q=uP+vec2(s.x,-s.y)+n*x;q=uAt+(q-uAt)*uSc;w=q;vec2 c=q/uView*2.-1.;gl_Position=vec4(c.x,-c.y,0,1);}`;
  const BIT_VS = HEAD + "layout(location=0) in vec4 a;layout(location=1) in vec4 b;uniform vec2 uView;uniform float uD;out vec4 k;out vec2 ro;void main(){k=b;ro=vec2(a.w,a.z*uD);vec2 c=a.xy/uView*2.-1.;gl_Position=vec4(c.x,-c.y,0,1);gl_PointSize=a.z*uD;}";
  const TENT_VS = HEAD + "layout(location=0) in vec2 a;layout(location=1) in vec4 b;uniform vec2 uView;out vec4 d;void main(){d=b;vec2 c=a/uView*2.-1.;gl_Position=vec4(c.x,-c.y,0,1);}";

  const rgb = (c) => (typeof c === "string" ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255) : c);
  const link = (gl, vs, fs) => { const mk = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; }, p = gl.createProgram(), v = mk(gl.VERTEX_SHADER, vs), f = mk(gl.FRAGMENT_SHADER, fs); gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p); return { p, v, f, u: null }; };
  const STAR = ["#ffd84a", "#ff74a8", "#6ac6ff", "#fff4dc", "#a9e23c"].map(rgb), PUFF = rgb("#fff4dc"), BOOM = [rgb("#ffd84a"), rgb("#ff9a3a"), rgb("#ff74a8")];
  PR.Stage = function (canvas, o) {
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: "low-power" }); if (!gl) return null;
    const W = o.w, H = o.h, C = { x: o.cx, y: o.cy }, mq = matchMedia("(prefers-reduced-motion: reduce)"), still = () => mq.matches, RX = 56, RY = 78; let D = 1, lost = false;
    /* 全部的著色器一開始就丟給顯示卡在背景編譯；要用的時候才問好了沒有 */
    const VS = { body: BODY_VS, bit: BIT_VS, tent: TENT_VS }, P = {}; gl.getExtension("KHR_parallel_shader_compile"); for (const k of Object.keys(FS)) P[k] = link(gl, VS[k] || QUAD, FS[k]);
    const prog = (k) => { const r = P[k]; if (r.u) return r; if (!gl.getProgramParameter(r.p, gl.LINK_STATUS) && !gl.isContextLost()) console.error("stage", k, gl.getProgramInfoLog(r.p), gl.getShaderInfoLog(r.v), gl.getShaderInfoLog(r.f)); r.u = {}; const n = gl.getProgramParameter(r.p, gl.ACTIVE_UNIFORMS) || 0; for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(r.p, i); r.u[a.name] = gl.getUniformLocation(r.p, a.name); } return r; };
    const GX = 8, GY = 22, grid = [], ix = []; for (let y = 0; y <= GY; y++) for (let x = 0; x <= GX; x++) grid.push(x / GX, y / GY); for (let y = 0; y < GY; y++) for (let x = 0; x < GX; x++) { const i = y * (GX + 1) + x; ix.push(i, i + 1, i + GX + 1, i + 1, i + GX + 2, i + GX + 1); }
    const vao = (fn) => { const v = gl.createVertexArray(); gl.bindVertexArray(v); fn(); gl.bindVertexArray(null); return v; }, buf = (t, d) => { const b = gl.createBuffer(); gl.bindBuffer(t, b); gl.bufferData(t, d, gl.STATIC_DRAW); return b; }, at = (i, n, st, of) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, st, of); };
    const qV = vao(() => { buf(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1])); at(0, 2, 0, 0); }), gV = vao(() => { buf(gl.ARRAY_BUFFER, new Float32Array(grid)); at(0, 2, 0, 0); buf(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ix)); });
    const MAXB = 200, bd = new Float32Array(MAXB * 8), td = new Float32Array(48 * 2 * 6); let bB, tB; const bV = vao(() => { bB = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bB); gl.bufferData(gl.ARRAY_BUFFER, bd.byteLength, gl.DYNAMIC_DRAW); at(0, 4, 32, 0); at(1, 4, 32, 16); }), tV = vao(() => { tB = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, tB); gl.bufferData(gl.ARRAY_BUFFER, td.byteLength, gl.DYNAMIC_DRAW); at(0, 2, 24, 0); at(1, 4, 24, 8); });
    function tex(src, mip) {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); if (mip) gl.generateMipmap(gl.TEXTURE_2D); return t;
    }
    const bind = (t, n, u) => { gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(u, n); };
    let atlas = null, gateT = null; const T = { c: ["#6a48e0", "#ff74a8", "#ff9a3a", "#ffd84a"].map(rgb), rim: rgb("#ae92ff"), drop: rgb("#ff74a8") }, skin = Object.fromEntries(Object.entries(PR.tent.SKIN).map(([k, v]) => [k, rgb(v)]));
    const ready = new Promise((ok) => { const i = new Image(); i.onload = () => { atlas = tex(i, true); wake(); ok(); setTimeout(warm, 30); }; i.onerror = ok; i.src = "/web/img/sprite-icons.webp"; });
    /* 每一支著色器先畫一個看不見的點：顯示卡真正的管線要第一次畫才會建好。畫完馬上把原本的樣子補回去（這一格不會保留上一格的內容） */
    function warm() { const ks = Object.keys(FS), go = () => { const k = ks.shift(); if (!k || lost) return; if (!raf) { const r = prog(k); gl.useProgram(r.p); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, 1, 1); gl.bindVertexArray(k === "body" ? gV : k === "bit" ? bV : k === "tent" ? tV : qV); for (const n of ["uTex", "uIco"]) if (r.u[n] && atlas) bind(atlas, 0, r.u[n]); gl.drawArrays(k === "bit" ? gl.POINTS : gl.TRIANGLE_STRIP, 0, k === "bit" ? 1 : 4); gl.disable(gl.SCISSOR_TEST); draw(); } else ks.push(k); setTimeout(go, 24); }; go(); }

    /* ---------- 現在的樣子 ---------- */
    const S = { t: 0, gate: 0, gv: 0, gt: 0, bits: [], orbs: [], lean: 0, lv: 0, lt: 0, bend: 0, bv: 0, sq: 0, sv: 0, x: 0, xv: 0, xt: 0, y: 0, yv: 0, yt: 0, sc: 1, scv: 0, sct: 1, lx: 0, ly: 0, ex: 0, ey: 0, hang: 0, ht: 0, talk: 0, wave: 0, wt: 0, cold: 0, ct: 0, float: 0, flT: 0, flash: 0, blink: 0, sl: 0, mx: -999, my: -999, up: 0, uv: 0, ut: 0, suck: 0, st: 0, hov: null };
    let cast = null, now = "", prev = "", swap = 1, raf = 0, last = 0, quiet = 0, slow = false, sucked = null, closed = null;
    const px = () => { const d = devicePixelRatio || 1; if (canvas.width !== Math.round(W * d) || canvas.height !== Math.round(H * d)) { canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); } D = d; };
    const q = (pr, x, y, w, h) => { gl.uniform4f(pr.u.uRect, x, y, w, h); gl.uniform2f(pr.u.uView, W, H); gl.bindVertexArray(qV); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }, v3 = (u, c) => gl.uniform3fv(u, c);
    const cy = () => C.y - S.up;  // 門和兩圈工具的中心：底下不夠放時整個往上提

    /* ---------- 星星、黏液、泡泡、煙、星爆 ---------- */
    function add(x, y, vx, vy, size, kind, life, col, g, sp) { if (S.bits.length >= MAXB || still()) return; S.bits.push({ x, y, vx, vy, size, kind, life, max: life, col, g: g || 0, r: Math.random() * 6.28, sp: sp || 0 }); }
    const pick = (a) => a[(Math.random() * a.length) | 0];
    function burst(x, y, n, kind, pow) {
      const p = pow || 1; for (let i = 0; i < n; i++) { const a = (i / n) * TAU + Math.random() * 0.7, v = (90 + Math.random() * 150) * p, c = Math.cos(a), q = Math.sin(a); if (kind === "drop") add(x, y, c * v * 1.2, q * v * 1.2 - 110 * p, 7 + Math.random() * 8, 1, 0.36 + Math.random() * 0.3, T.drop, 1050); else if (kind === "bubble") add(x + (Math.random() - 0.5) * 22, y, (Math.random() - 0.5) * 30, -40 - Math.random() * 50, 8 + Math.random() * 10, 2, 0.7 + Math.random() * 0.6, PUFF, -20); else if (kind === "puff") add(x + c * 10, y + q * 6, c * v * 0.7, q * v * 0.34, 20 + Math.random() * 15, 3, 0.26 + Math.random() * 0.16, PUFF, 0, (Math.random() - 0.5) * 3); else add(x, y, c * v, q * v, 11 + Math.random() * 9, 0, 0.32 + Math.random() * 0.26, pick(STAR), 120, 5); } wake();
    }
    function boom(x, y, r) { add(x, y, 0, 0, r * 2, 4, 0.17, BOOM[1], 0); add(x, y, 0, 0, r * 1.5, 4, 0.14, BOOM[0], 0); wake(); }

    /* ---------- 一格 ---------- */
    let dripT = 0;
    function step(dt) {
      if (!still()) S.t += dt; else { S.gate = S.gt; S.gv = 0; S.up = S.ut; S.suck = S.st; } const sp = (k, v, to, a, c) => { [S[k], S[v]] = M.spring(S[k], S[v], to, a, c, dt); };
      sp("gate", "gv", S.gt, S.gt > 0.5 ? 340 : S.fast ? 2400 : 520, S.gt > 0.5 ? 19 : S.fast ? 98 : 44); if (S.gate < 0) { S.gate = 0; S.gv = 0; } if (closed && S.gate < 0.06) { const f = closed; closed = null; f(); } sp("up", "uv", S.ut, 260, 21); const d1 = S.st - S.suck; if (d1) S.suck += Math.sign(d1) * Math.min(Math.abs(d1), dt / 0.15); else if (sucked) { const f = sucked; sucked = null; f(); }
      sp("lean", "lv", S.lt + S.sl, 120, 9.5); sp("bend", "bv", -S.lv * 0.05 - S.lean * 0.35, 90, 6.4); sp("sq", "sv", 0, 250, 12.5); sp("x", "xv", S.xt, 210, 17); sp("y", "yv", S.yt, 240, 15); sp("sc", "scv", S.sct, 260, 17);
      const near = (k, to, r) => { S[k] = lerp(S[k], to, 1 - Math.exp(-dt * r)); }; near("ex", S.lx, 16); near("ey", S.ly, 16); near("hang", S.ht, 14); near("wave", S.wt, 8); near("cold", S.ct, 5); near("flash", 0, 9); S.lt *= Math.exp(-dt * 7); S.talk *= Math.exp(-dt * 11); near("float", S.flT, 2.5); if (swap < 1) swap = Math.min(1, swap + dt / (S.swT || 0.13)); if (S.blink > 0) S.blink = Math.max(0, S.blink - dt);
      const open = S.gate > 0.01, calmGate = open && Math.abs(S.gate - S.gt) < 0.003 && Math.abs(S.gv) < 0.02; let live = Math.abs(S.gate - S.gt) > 0.003 || Math.abs(S.gv) > 0.02 || Math.abs(S.up - S.ut) > 0.2 || Math.abs(S.uv) > 2 || S.suck !== S.st || swap < 1 || S.flash > 0.01 || S.blink > 0 || S.wave > 0.01 || S.talk > 0.01 || S.float > 0.02 || S.flT > 0;
      for (const [a, b, e] of [["lean", "lv", 0.004], ["bend", "bv", 0.004], ["sq", "sv", 0.003], ["x", "xv", 0.15], ["y", "yv", 0.15], ["sc", "scv", 0.003]]) if (Math.abs(S[b]) > e * 9) live = true; if (Math.abs(S.ex - S.lx) > 0.01 || Math.abs(S.ey - S.ly) > 0.01 || Math.abs(S.x - S.xt) > 0.2 || Math.abs(S.y - S.yt) > 0.2 || Math.abs(S.hang - S.ht) > 0.01 || Math.abs(S.sc - S.sct) > 0.004 || Math.abs(S.lean - S.lt - S.sl) > 0.004 || Math.abs(S.cold - S.ct) > 0.01) live = true;
      for (const b of S.orbs) {
        b.wait -= dt; if (b.wait > 0) { live = true; continue; } const was = b.h; if (b.bye) b.s = Math.max(0, b.s - dt / 0.17); else [b.s, b.v] = M.spring(b.s, b.v, 1, b.ring ? 300 : 230, b.ring ? 23 : 20, dt); [b.h, b.hv] = M.spring(b.h, b.hv, b.on ? 1 : 0, 340, 17, dt); if (b.g < 1) b.g = Math.min(1, b.g + dt / 0.62); if (b.pop) b.pop = Math.min(1, b.pop + dt / 0.16); b.wob *= Math.exp(-dt * 7);
        /* 觸手：跟著球伸出去（e 0→1），到了就放開、捲一下、縮回門裡（e 1→2） */
        if (b.e < 1) { b.e = Math.min(1, b.s); if (b.s > 0.985 && !b.bye) { b.e = 1.0001; b.wob = 1; } } else if (b.e < 2) b.e = Math.min(2, b.e + dt / 0.3);
        if (b.bye || b.g < 1 || b.pop || b.e < 2 || b.wob > 0.02 || Math.abs(b.s - 1) > 0.004 || Math.abs(b.v) > 0.02 || Math.abs(b.h - was) > 0.002) live = true; const dx = S.mx - b.x, dy = S.my - b.y + S.up, d = Math.hypot(dx, dy) || 1, pull = S.mx < 0 ? 0 : Math.exp(-d / 60) * 0.1 * Math.min(1, d / 14); b.px = lerp(b.px, (dx / d) * pull, 1 - Math.exp(-dt * 14)); b.py = lerp(b.py, (dy / d) * pull, 1 - Math.exp(-dt * 14));
      }
      S.orbs = S.orbs.filter((b) => !(b.bye && b.s <= 0) && !(b.pop >= 1));
      if (S.gate > 0.6 && S.gt && (dripT -= dt) < 0 && !still()) { dripT = 0.5 + Math.random() * 0.9; const a = Math.random() * TAU, v = 95; add(C.x + Math.cos(a) * RX, cy() + Math.sin(a) * RY, Math.cos(a) * v - Math.sin(a) * v, Math.sin(a) * v + Math.cos(a) * v - 60, 7 + Math.random() * 7, Math.random() < 0.5 ? 0 : 1, 0.5, Math.random() < 0.5 ? pick(STAR) : T.drop, 520, 4); }
      for (const p of S.bits) { p.life -= dt; if (p.kind !== 4) { const f = Math.exp(-dt * (p.kind === 3 ? 7 : 1.1)); p.vx *= f; p.vy = p.vy * f + p.g * dt; } p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.sp * dt; } S.bits = S.bits.filter((p) => p.life > 0); if (S.bits.length) live = true; return live ? 2 : !still() && (calmGate || S.orbs.length) ? 1 : 0;
    }
    const where = (b) => { const [x, y] = M.fly(b.x - C.x, b.y - C.y, b.s), f = still() ? 0 : Math.min(1, b.s) * 1.4; return [C.x + x + Math.cos(S.t * 1.1 + b.seed * 7) * f * 0.6, cy() + y + Math.sin(S.t * 1.7 + b.seed * 5) * f]; };
    function arm(P, flip) { const n = P.length; let j = 0, ph = 0; for (let i = 0; i < n; i++) { const p = P[i]; if (i) ph += (p.s - P[i - 1].s) / Math.max(4.5, p.w * 1.12); const k = (p.w + 1.4) / Math.max(0.7, p.w), c = Math.cos(p.a), q = Math.sin(p.a); for (const v of [-k, k]) { td[j++] = p.x - q * p.w * v; td[j++] = p.y + c * p.w * v; td[j++] = p.s; td[j++] = v; td[j++] = p.w; td[j++] = ph; } } const r = prog("tent"); gl.useProgram(r.p); gl.uniform2f(r.u.uView, W, H); v3(r.u.uS, skin.skin); v3(r.u.uK, skin.dark); v3(r.u.uB, skin.belly); v3(r.u.uP, skin.suck); gl.uniform1f(r.u.uF, flip ? -1 : 1); gl.uniform1f(r.u.uPx, D); gl.bindVertexArray(tV); gl.bindBuffer(gl.ARRAY_BUFFER, tB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, td.subarray(0, j)); gl.drawArrays(gl.TRIANGLE_STRIP, 0, n * 2); }
    /* 遞工具的觸手、門口閒著的三隻 */
    function arms() {
      if (still()) return; const cY = cy();
      for (const b of S.orbs) if (b.wait <= 0 && b.e < 2 && b.s > 0.04) { const [x, y] = where(b), dx = x - C.x, dy = y - cY, d = Math.hypot(dx, dy) || 1, a = [C.x + (dx / d) * 16, cY + (dy / d) * 22], side = b.x < C.x ? 1 : -1, go = b.e > 1 ? b.e - 1 : 0, r = b.r * Math.min(1, b.s) + 3; if (go <= 0) arm(PR.tent.hold({ a, c: [x, y], r, turn: 3.1, side, w: b.ring ? 7 : 8, wave: 0.25, t: S.t, ph: b.seed, n: 16, m: 14 }), side < 0); else { const k = 1 - PR.tent.ease(go), t = [a[0] + dx * (1 - 16 / d) * k * 0.9, a[1] + dy * (1 - 22 / d) * k * 0.9]; if (k > 0.04) arm(PR.tent.curve({ a, b: t, bend: -side * 0.35 * (0.4 + go), wave: 0.5 + go * 1.4, t: S.t * 1.6, ph: b.seed, curl: side * (3 + go * 3), tail: d * 0.34 * k, w: 8 * Math.min(1, k * 1.6), n: 14, m: 12 }), side < 0); } }
      if (S.gate > 0.3) [[2.62, 46, 9.5, 1], [0.5, 42, 9, -1], [-2.5, 34, 8, 1]].forEach(([an, len, w, side], i) => { const g = Math.min(1, (S.gate - 0.3) / 0.6), h = S.hov, n = Math.sin(S.t * (1.5 + i * 0.3) + i * 2), a = [C.x + Math.cos(an) * RX * 0.72 * S.gate, cY + Math.sin(an) * RY * 0.78 * S.gate]; let to = an + n * 0.2, L = len * g; if (h) { const d = Math.atan2(h.y - S.up - a[1], h.x - a[0]); let q = d - an; q = Math.atan2(Math.sin(q), Math.cos(q)); if (Math.abs(q) < 1.5) { to = an + q * 0.75; L *= 1.18; } } arm(PR.tent.curve({ a, b: [a[0] + Math.cos(to) * L, a[1] + Math.sin(to) * L], bend: side * 0.3, wave: 0.34, t: S.t * 0.8, ph: i * 2, curl: -side * (3.6 + n * 0.8), tail: L * 0.75, w: w * g, n: 12, m: 14 }), side > 0); });
    }
    function draw() {
      px(); gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); let p; const pose = cast && cast[now], cY = cy(), far = S.bits.filter((b) => b.kind > 2);
      if (pose && S.suck < 0.98) { const [, y, , h] = pose.rect, fy = C.y + y + h, lift = clamp(1 + (S.y - S.yt - S.up) / 60 - S.hang * 0.6, 0, 1.1) * (1 - S.suck), w = (pose.shade || 46) * 0.8; if (lift > 0.16) { p = prog("shade"); gl.useProgram(p.p); gl.uniform1f(p.u.uA, 0.26 * lift); q(p, C.x + S.x - w * lift, fy + S.yt - 6, w * 2 * lift, 10); } }
      if (far.length) dots(far); if (S.gate > 0.004) { p = prog("gate"); gl.useProgram(p.p); gl.uniform1f(p.u.uT, S.t); gl.uniform1f(p.u.uOpen, S.gate); gl.uniform1f(p.u.uOn, gateT ? 1 : 0); v3(p.u.uA, T.c[0]); v3(p.u.uB, T.c[1]); v3(p.u.uC, T.c[2]); v3(p.u.uD, T.c[3]); v3(p.u.uR, T.rim); bind(gateT || atlas, 0, p.u.uTex); q(p, C.x - RX * 1.3, cY - RY * 1.3, RX * 2.6, RY * 2.6); }
      arms(); if (pose && S.suck < 0.995) figure(pose);
      if (atlas) { p = prog("orb"); gl.useProgram(p.p); gl.uniform1f(p.u.uT, S.t); gl.uniform2f(p.u.uView, W, H); bind(atlas, 0, p.u.uIco); gl.bindVertexArray(qV); const [cw, ch] = PR.spGrid; for (const b of S.orbs) if (b.wait <= 0 && b.s > 0.02) {
        const [x, y] = where(b), pop = b.pop || 0, k = Math.min(1.2, b.s) * (1 + b.h * 0.16) * (b.down ? 0.9 : 1) * (1 + pop * 0.45), sz = b.r * k * 2.8; gl.uniform1f(p.u.uS, b.s * (1 - pop)); gl.uniform1f(p.u.uH, clamp(b.h, 0, 1.2)); gl.uniform1f(p.u.uOn, b.lit ? 1 : 0); gl.uniform1f(p.u.uDim, b.dim && !b.on ? 0 : 1); gl.uniform1f(p.u.uWob, b.wob + Math.min(0.5, Math.abs(b.hv) * 0.05)); v3(p.u.uCol, b.c0); v3(p.u.uDark, b.c1); v3(p.u.uLite, b.c2); gl.uniform1f(p.u.uArc, b.arc || 0);
        const i = PR.spAt(b.icon); gl.uniform4f(p.u.uCell, (i % cw) / cw, Math.floor(i / cw) / ch, b.arc ? 0 : 1 / cw, b.arc ? 0 : 1 / ch); const [a, gx, gy, gw, gh] = b.g < 1 ? M.gesture(ACT[b.icon], b.g) : [0, 0, 0, 1, 1], e = (a * Math.PI) / 180, c = Math.cos(e), s = Math.sin(e), iw = 1 / (Math.abs(gw) < 0.05 ? 0.05 : gw), ih = 1 / (Math.abs(gh) < 0.05 ? 0.05 : gh); gl.uniformMatrix2fv(p.u.uM, false, [c * iw, -s * ih, s * iw, c * ih]); gl.uniform2f(p.u.uOff, gx + b.px, gy + b.py); gl.uniform1f(p.u.uG, b.g < 1 ? -0.4 + b.g * 2.4 : -9); gl.uniform4f(p.u.uRect, x - sz / 2, y - sz / 2, sz, sz); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      } }
      const near = S.bits.filter((b) => b.kind < 3); if (near.length) dots(near); gl.bindVertexArray(null);
    }
    function dots(list) { let n = 0; for (const b of list) { const l = clamp(b.life / b.max, 0, 0.999), i = n++ * 8, grow = b.kind === 4 ? 0.55 + 0.45 * Math.min(1, (1 - l) * 3.2) : b.kind === 3 ? 0.5 + 0.5 * Math.sin(Math.min(1, (1 - l) * 1.25 + 0.2) * Math.PI) : Math.min(1, l * 2.4); bd[i] = b.x; bd[i + 1] = b.y; bd[i + 2] = b.size * grow; bd[i + 3] = b.kind === 1 ? Math.atan2(b.vy, b.vx) : b.r; bd[i + 4] = b.col[0]; bd[i + 5] = b.col[1]; bd[i + 6] = b.col[2]; bd[i + 7] = b.kind + l; } const p = prog("bit"); gl.useProgram(p.p); gl.uniform2f(p.u.uView, W, H); gl.uniform1f(p.u.uD, D); gl.bindVertexArray(bV); gl.bindBuffer(gl.ARRAY_BUFFER, bB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, bd.subarray(0, n * 8)); gl.drawArrays(gl.POINTS, 0, n); }
    /* 角色：一個姿勢是一張貼圖（睜眼、閉眼、嘴形）＋分開的瞳孔 */
    function figure(pose) {
      const p = prog("body"); gl.useProgram(p.p); const br = Math.sin((S.t * TAU) / 3.6) * S.float, k = S.suck, e = k * k, anchor = [C.x + S.x * (1 - e), C.y - S.up + S.y * (1 - e) + br * 2.2];
      const layer = (ps, a, flash) => {
        const [x, y, w, h] = ps.rect, foot = anchor[1] + y + h, top = anchor[1] + y, hang = S.hang, py = lerp(foot, top + h * 0.2, hang);
        gl.uniform2f(p.u.uView, W, H); gl.uniform2f(p.u.uP, anchor[0], py); gl.uniform2f(p.u.uAt, anchor[0], anchor[1]); gl.uniform1f(p.u.uH, h); gl.uniform1f(p.u.uLean, S.lean * (1 - hang * 0.4) + e * 2.6); gl.uniform1f(p.u.uBend, clamp(S.bend, -1.1, 1.1) * (1 + hang * 1.4) + e * 1.6); gl.uniform1f(p.u.uSq, clamp(S.sq + br * 0.012 + S.talk * 0.035, -0.42, 0.42)); gl.uniform1f(p.u.uBulge, -S.sq * 0.25); gl.uniform1f(p.u.uWave, S.wave * 0.16); gl.uniform1f(p.u.uT, S.t); gl.uniform1f(p.u.uSc, S.sc * (1 - e));
        gl.uniform1f(p.u.uA, a); gl.uniform1f(p.u.uRim, clamp(S.gate, 0, 1)); gl.uniform1f(p.u.uFlash, flash); gl.uniform1f(p.u.uCold, S.cold * 0.55); v3(p.u.uC, PUFF);
        const mouth = ps.talk && (S.mouth > 0.55 ? ps.talk[2] : S.mouth > 0.16 ? ps.talk[1] : ps.talk[0]), t = S.blink > 0 && ps.shut ? ps.shut : mouth || ps.open; bind(t, 0, p.u.uTex); gl.uniform2f(p.u.uTx, 1 / ps.tw, 1 / ps.th); gl.uniform4f(p.u.uUv, 0, 0, 1, 1); gl.uniform4f(p.u.uRect, anchor[0] + x, anchor[1] + y, w, h); gl.bindVertexArray(gV); gl.drawElements(gl.TRIANGLES, ix.length, gl.UNSIGNED_SHORT, 0);
        if (ps.eyes && !(S.blink > 0 && ps.shut)) { gl.uniform1f(p.u.uRim, 0); for (const e of ps.eyes) { bind(e.tex, 0, p.u.uTex); gl.uniform2f(p.u.uTx, 0, 0); gl.uniform4f(p.u.uRect, anchor[0] + e.x + S.ex * e.rx, anchor[1] + e.y + S.ey * e.ry, e.w, e.h); gl.drawElements(gl.TRIANGLES, ix.length, gl.UNSIGNED_SHORT, 0); } }
      };
      if (swap < 1 && S.hot && prev && cast[prev]) layer(swap < 0.5 ? cast[prev] : pose, 1, swap < 0.5 ? Math.min(1, swap * 4) : clamp(2.1 - swap * 2, S.flash, 1)); else layer(pose, 1, S.flash);  // 變身：整個變成奶油色的剪影、從剪影裡換成新的。一般的直接換格，靠身體壓扁彈回來接起來
    }
    function tick(t) { raf = 0; if (lost) return; if (slow && last && t - last < 27) { raf = requestAnimationFrame(tick); return; } const dt = clamp(last ? (t - last) / 1000 : 0.016, 0.001, 0.05); last = t; const live = step(dt); draw(); slow = live === 1; if (live) { quiet = 0; raf = requestAnimationFrame(tick); } else if (quiet++ < 2) raf = requestAnimationFrame(tick); else last = 0; }
    function wake() { quiet = 0; slow = false; if (!raf && !lost) { last = 0; raf = requestAnimationFrame(tick); } }
    addEventListener("resize", wake); canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); lost = true; cancelAnimationFrame(raf); raf = 0; if (o.onlost) o.onlost(); });

    return {
      S, C, ready, tex, wake, burst, boom, get busy() { return !!raf; }, get pose_() { return now; }, get gate() { return S.gate; },
      theme(c, img) { if (c) { if (c.c) T.c = c.c.map(rgb); if (c.rim) T.rim = rgb(c.rim); if (c.drop) T.drop = rgb(c.drop); } if (gateT) gl.deleteTexture(gateT); gateT = img ? tex(img) : null; wake(); },
      portal(on, how) { if (!!S.gt === !!on) return; S.gt = on ? 1 : 0; S.fast = how === "fast"; if (S.fast) for (const b of S.bits) b.life = Math.min(b.life, 0.08); if (how) return wake(); if (on && !still()) { boom(C.x, C.y - S.ut, 92); burst(C.x, C.y - S.ut, 9, "star", 1.3); burst(C.x, C.y - S.ut, 6, "drop", 1.2); } else if (!on && !still()) burst(C.x, cy(), 5, "puff", 0.7); wake(); },
      gone() { if (still() || S.gate < 0.06) return Promise.resolve(); wake(); return new Promise((r) => { const f = closed; closed = r; if (f) f(); setTimeout(r, 260); }); },
      lift(y) { S.ut = y || 0; if (still()) S.up = S.ut; wake(); },
      suck(on) { S.st = on ? 1 : 0; if (still() || S.suck === S.st) { S.suck = S.st; wake(); return Promise.resolve(); } wake(); return new Promise((r) => { const f = sucked; sucked = r; if (f) f(); setTimeout(r, 400); }); },
      /* 一批星球：已經在的留著（只更新），不在清單裡的收回去 */
      orbs(list) {
        const keep = new Map(S.orbs.filter((b) => !b.bye && !b.pop).map((b) => [b.id, b])), next = []; const skin_ = (d) => ({ c0: rgb(d.disc[0]), c1: rgb(d.disc[1]), c2: rgb(d.disc[2]) });
        for (const d of list) { const b = keep.get(d.id); if (b) { Object.assign(b, d, skin_(d)); keep.delete(d.id); next.push(b); } else next.push(Object.assign({ s: 0, v: 0, h: 0, hv: 0, g: 1, e: 0, wob: 0, px: 0, py: 0, seed: Math.random() * 9 + 1, wait: d.delay || 0 }, d, skin_(d), still() ? { s: 1, e: 2, wait: 0 } : {})); }
        for (const b of keep.values()) b.bye = true; S.orbs = [...S.orbs.filter((b) => b.bye || b.pop), ...next]; S.hov = null; wake();
      },
      clear(id) { for (const b of S.orbs) { if (b.id === id && !b.bye) { b.pop = 0.001; const [x, y] = where(b); boom(x, y, 46); burst(x, y, 9, "star", 1.1); burst(x, y, 5, "drop", 0.9); } else { b.bye = true; b.wait = 0; } } S.hov = null; wake(); },
      hover(id) { S.hov = null; for (const b of S.orbs) { const on = b.id === id; if (on) S.hov = b; if (on && !b.on) { b.g = 0; const [x, y] = where(b); for (let i = 0; i < 4; i++) { const a = -2.6 + i * 0.7; add(x + Math.cos(a) * b.r, y + Math.sin(a) * b.r, Math.cos(a) * 80, Math.sin(a) * 80, 9 + Math.random() * 5, 0, 0.3, pick(STAR), 160, 5); } } b.on = on; } wake(); },
      point(x, y) { S.mx = x; S.my = y; if (S.orbs.length) wake(); }, press(id) { for (const b of S.orbs) b.down = b.id === id; wake(); },
      cast(c) { cast = c; if (!c) { now = prev = ""; swap = 1; } else if (!c[now]) now = Object.keys(c)[0]; wake(); },
      pose(n, x) { if (!cast || !cast[n] || n === now) return; prev = now; now = n; swap = still() ? 1 : 0; S.hot = !!(x && x.hot); S.swT = (x && x.time) || 0.13; if (x && x.flash) S.flash = x.flash; if (!still()) S.sv += x && x.kick != null ? x.kick : 2.2; wake(); },
      look(x, y) { const d = Math.hypot(x, y) || 1, k = Math.min(1, d / 170); S.lx = (x / d) * k; S.ly = (y / d) * k; S.lt = S.hang < 0.5 ? clamp(S.lx * 0.05, -0.06, 0.06) + S.lt : S.lt; wake(); },
      shove(vx, vy) { if (still()) return; S.lt = clamp(-vx * 0.028, -0.85, 0.85); S.lv += clamp(-vx * 0.16, -5, 5); S.sv += clamp(vy * 0.035, -1.6, 1.6); wake(); },
      squash(v) { if (still()) return; S.sv -= v; wake(); }, kick(v) { if (still()) return; S.yv -= v; wake(); }, hang(on) { S.ht = on ? 1 : 0; wake(); },
      move(x, y) { S.xt = x; S.yt = y; if (still()) { S.x = x; S.y = y; } wake(); }, scale(v) { S.sct = v; wake(); }, slant(a) { S.sl = a; wake(); }, tilt(a) { if (still()) return; S.lt = a; S.lv += a * 3; wake(); },
      mouth(v) { S.mouth = v; S.talk = Math.max(S.talk, v); wake(); }, blink(ms) { S.blink = (ms || 110) / 1000; wake(); }, dizzy(on) { S.wt = on ? 1 : 0; wake(); }, cold(v) { S.ct = v; wake(); }, float(on) { S.flT = on && !still() ? 1 : 0; wake(); }, flash(v) { S.flash = v; wake(); },
      dispose() { lost = true; removeEventListener("resize", wake); cancelAnimationFrame(raf); raf = 0; const e = gl.getExtension("WEBGL_lose_context"); if (e) e.loseContext(); },
    };
  };
})(window.PR = window.PR || {});
