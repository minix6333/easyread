/* 桌面精靈的舞台：一張透明的 WebGL 畫布，由下往上是影子、傳送門、液體、角色、玻璃球（工具）、火花。
     const st = PR.Stage(canvas, { w, h, cx, cy })      cx、cy 是角色的中心（CSS 像素）
     st.theme({ a, b, deep }, 圖)     傳送門和液體的顏色；給圖就用那張圖轉（匯入的角色素材），沒有就自己畫一個漩渦
     st.portal(開不開)                st.orbs([{ id, icon, x, y, r, tone, delay }])、st.clear(按下的那一顆)
     st.cast({ 姿勢: {...} })、st.pose(名字, { flash })     角色的貼圖和姿勢（puppet.js 準備好的）
     st.look(x, y)  st.shove(vx, vy)  st.squash(力道)  st.hang(開不開)  st.edge("l"|"r"|"", 探出來多少)
     st.hover(id)  st.press(id)  st.burst(x, y, 幾顆, 種類)  st.level(0–1 或 null)
   角色不是一張死的圖：貼在一片會彎的網格上，身體有彈簧——拖著走會甩、放下會壓扁再彈回來、說話時會跟著點。
   沒有東西在動就不畫下一格，停在桌面上不吃效能。純函式在 PR.stageMath（tests/test_sprite_stage.cjs）。 */
(function (PR) {
  "use strict";
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, t) => a + (b - a) * t, TAU = Math.PI * 2;
  /* ---------- 算位置的（不碰畫面） ---------- */
  const M = PR.stageMath = {
    /* 一圈裡第 i 個放哪裡：以正上方為中心往兩邊排，最多展開 210 度 */
    spot(i, n, r, step) { const st = Math.min(step || 30, n > 1 ? 210 / (n - 1) : 0), a = ((270 - (st * (n - 1)) / 2 + st * i) * Math.PI) / 180; return [Math.cos(a) * r, Math.sin(a) * r]; },
    /* 玻璃球出來的路：從門心一邊轉一邊甩出去；s 從 0 到 1（彈簧會稍微超過 1） */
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
  const HEAD = "#version 300 es\nprecision highp float;\n", NOISE = `
    float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
    float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
    float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*vn(p);p=p*2.03+17.1;a*=.5;}return s;}
    mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}`;
  const QUAD = HEAD + "layout(location=0) in vec2 a;uniform vec4 uRect;uniform vec2 uView;out vec2 v;void main(){v=a;vec2 p=(uRect.xy+a*uRect.zw)/uView*2.-1.;gl_Position=vec4(p.x,-p.y,0,1);}";
  const FS = {
    /* 影子：地上一片、跳起來會變小變淡 */
    shade: HEAD + "in vec2 v;out vec4 o;uniform float uA;void main(){vec2 q=v*2.-1.;float d=exp(-dot(q,q)*3.2)*uA;o=vec4(0,.02,.03,1)*d;}",
    /* 傳送門。p 是拉成正圓之後的座標：邊緣會抖、往裡面捲。兩段旋轉輪流淡入淡出，才不會越捲越緊 */
    gate: HEAD + NOISE + `in vec2 v;out vec4 o;uniform float uT,uOpen,uOn,uPx;uniform sampler2D uTex;uniform vec3 uA,uB,uD;
    vec4 tex(vec2 p,float w){float r=length(p);vec2 q=rot(w*(1.15-r)*2.6)*p;q*=1.-.05*w*(1.-r);return texture(uTex,clamp(q*.5+.5,.002,.998));}
    void main(){vec2 p=(v*2.-1.)*1.42/max(uOpen,.001);float r=length(p),a=atan(p.y,p.x);
      vec2 cs=vec2(cos(a),sin(a));float wob=.030*sin(a*5.+uT*2.3)+.022*sin(a*9.-uT*3.1)+.018*sin(a*3.+uT*1.4)+.05*(vn(cs*2.4+uT*.8)-.5);vec2 q=p/(1.+wob);float rr=length(q);vec4 c;
      if(uOn>.5){float f1=fract(uT*.22),f2=fract(uT*.22+.5);q=rot(uT*.42)*q;vec4 c1=tex(q,f1*.9),c2=tex(q,f2*.9);c=mix(c1,c2,smoothstep(.25,.75,abs(f1*2.-1.)));
        float fl=pow(vn(rot(uT*1.1)*cs*2.6+vec2(rr*4.-uT*1.9,rr*2.)),3.)*smoothstep(.2,.85,rr)*c.a;c.rgb+=(uA*.55+.25)*fl*.9;c.rgb=mix(c.rgb,uD*c.a,(1.-smoothstep(.0,.62,rr))*.34);}
      else{float l=log(max(rr,.02));vec2 sw=rot(l*2.2-uT*.55)*cs,s2=rot(-l*3.+uT*.7)*cs;float s=fbm(sw*1.5+vec2(l*1.6+uT*.9,l))+.35*fbm(s2*2.2+vec2(l*3.+uT*1.6,0.));float band=smoothstep(.52,.86,s),core=1.-smoothstep(.0,.9,rr);
        vec3 k=mix(uB,uA,band);k=mix(k,vec3(1),smoothstep(.86,1.05,s)*.85);k=mix(k,uD,core*.78*(1.-band*.55));float rim=smoothstep(.74,.95,rr);k=mix(k,uA,rim*.75);k=mix(k,vec3(1.),smoothstep(.62,.8,vn(rot(uT*.8)*cs*3.2+rr*3.))*rim*.8);float al=smoothstep(1.,.965,rr);c=vec4(k*al,al*.97);}
      float ink=smoothstep(1.042,1.022,rr)*smoothstep(.978,1.0,rr);c=mix(c,vec4(vec3(.02,.07,.06),1.),ink*.9*(1.-uOn));
      float halo=exp(-max(rr-.97,0.)*7.)*.62;halo*=.82+.18*sin(uT*2.+a*3.);c+=vec4(uA*halo*.8,halo*.34)*(1.-c.a);o=c*smoothstep(0.,.12,uOpen);}`,
    /* 液體：門和剛甩出來的球之間拉出來的絲。場加起來超過 1 的地方就是液體 */
    goo: HEAD + NOISE + `in vec2 v;out vec4 o;uniform vec4 uRect;uniform vec3 uBall[24];uniform int uN;uniform vec2 uC,uE;uniform float uT,uK;uniform vec3 uA,uB,uD;
    float B(vec2 p){float f=0.;for(int i=0;i<24;i++){if(i>=uN)break;vec2 d=p-uBall[i].xy;float R=uBall[i].z*2.15,k=max(0.,1.-dot(d,d)/(R*R));f+=k*k*1.63;}return f;}
    float F(vec2 p){vec2 q=(p-uC)/uE;float k=max(0.,1.-dot(q,q)/2.4);return k*k*2.94+B(p);}
    void main(){vec2 p=uRect.xy+v*uRect.zw;p+=(vec2(vn(p*.05+uT),vn(p*.05-uT))-.5)*3.;float f=F(p),by=B(p);if(f<.9||by<.02){o=vec4(0);return;}vec2 q=(p-uC)/uE;float e=1.2;vec2 g=vec2(F(p+vec2(e,0))-f,F(p+vec2(0,e))-f);vec3 n=normalize(vec3(-g*13.,1.));
      float a=smoothstep(.93,1.02,f),in_=smoothstep(.84,1.02,length(q)),lit=dot(n,normalize(vec3(-.5,-.75,.6)));vec3 c=mix(uB,uA,smoothstep(.12,.52,lit));c=mix(c,mix(uA,vec3(1.),.45),smoothstep(.57,.66,lit)*.55);float flow=vn(vec2(p.x*.07+uT*2.1,p.y*.07-uT*1.6));c=mix(c,uA*1.08,smoothstep(.55,.75,flow)*.5);c=mix(c,uD,smoothstep(.2,-.45,lit)*.5);c=mix(c,vec3(1.,1.,.94),smoothstep(.60,.70,lit)*smoothstep(1.16,1.26,f)*smoothstep(1.62,1.44,f));float ink=1.-smoothstep(1.03,1.13,f);c=mix(c,vec3(.02,.08,.06),ink);a*=in_*smoothstep(.02,.34,by)*uK;o=vec4(c*a,a);}`,
    /* 玻璃球：裡面有一小團星雲，圖示浮在中間，外面一層玻璃 */
    orb: HEAD + NOISE + `in vec2 v;out vec4 o;uniform float uT,uS,uH,uOn,uDim,uPx,uG;uniform vec2 uSeed;uniform vec3 uCol,uA;uniform sampler2D uIco,uGlo;uniform vec4 uCell;uniform mat2 uM;uniform vec2 uOff,uLook;uniform float uArc;
    void main(){vec2 q=(v*2.-1.)*1.62;float r=length(q),aa=1.62*2./uPx*1.2;vec4 c=vec4(0);
      float sh=exp(-pow(length(q-vec2(0.,.30))/.98,4.)*1.5)*.46;c=vec4(0,.01,.02,1.)*sh*(1.-smoothstep(1.5,1.62,r));
      vec3 hot=mix(uCol,uA,.35);float gl=exp(-max(r-1.,0.)*(6.2-uH*2.4))*(.20+uH*.72+uOn*.34)*(1.-smoothstep(1.2,1.6,r));c.rgb+=hot*gl;c.a=max(c.a,gl*.5);
      if(r<1.+aa){float nz=sqrt(max(0.,1.-r*r));vec3 n=vec3(q,nz);vec2 uv=q*(.62+.38*nz)+uSeed;
        float t=uT*(.16+uH*.34);vec2 w=vec2(fbm(uv*1.5+vec2(t,-t*.7)),fbm(uv*1.5+vec2(-t*.8,t)+5.2));float neb=fbm(uv*2.1+w*1.9+t*.3);neb=smoothstep(.34,.86,neb+(-q.y*-.22)+uH*.10);
        vec3 base=mix(vec3(.022,.060,.068),vec3(.075,.165,.175),smoothstep(.9,-.9,q.y)*nz);base=mix(base,uCol*.55+vec3(.02,.05,.06),neb*(.55+uH*.35));base+=hot*pow(neb,3.)*(.35+uH*.75);
        float st=step(.9935,h21(floor((uv+w*.1)*26.)))*(.5+.5*sin(uT*3.+h21(floor(uv*26.)+3.)*40.));base+=vec3(.8,1.,.9)*st*.75*nz;
        vec2 iq=uM*(q-uOff)/.70;vec2 iu=iq*.5+.5;float in_=step(0.,iu.x)*step(iu.x,1.)*step(0.,iu.y)*step(iu.y,1.);vec2 cu=uCell.xy+clamp(iu,.004,.996)*uCell.zw;
        vec4 ic=texture(uIco,cu)*in_;float pulse=.72+.28*sin(uT*2.4+uSeed.x*9.);float g1=textureLod(uGlo,cu,1.).a*in_,g2=textureLod(uGlo,cu,3.2).a*in_;vec3 gc=textureLod(uGlo,cu,2.).rgb;
        float shd=textureLod(uIco,uCell.xy+clamp(iu-vec2(.03,.07),.004,.996)*uCell.zw,2.2).a*in_;base*=1.-shd*.5;base+=gc*g2*(.34+uH*.5)*pulse;
        vec3 col=base*(1.-ic.a)+ic.rgb*(1.+uH*.10);col+=gc*g1*(.10+uH*.35)*pulse;float sheen=smoothstep(.16,0.,abs(iu.x+iu.y*.5-uG))*ic.a;col+=sheen*.55;
        float fr=pow(1.-nz,2.6);vec3 rim=mix(vec3(.42,.95,.84),uA,smoothstep(-.3,.9,q.x*.5+q.y));col+=rim*fr*(.62+uH*.5+uOn*.4);col+=mix(uA,uCol,.5)*smoothstep(.55,1.,q.y*.9+.1)*smoothstep(.35,.05,nz)*.5;
        vec2 h=(rot(.62)*(q-vec2(-.42,-.52)+uLook*1.6))/vec2(.36,.17);float hl=smoothstep(1.,.72,length(h));col=mix(col,vec3(1.),hl*.52);col+=smoothstep(.10,.05,length(q-vec2(-.68,-.18)))*.5;
        if(uArc>0.){col*=mix(1.,.45,smoothstep(.72,.2,r));float an=fract(atan(q.x,-q.y)/6.2832+1.),bd=smoothstep(.055,.02,abs(r-.79));col+=vec3(.05,.12,.09)*bd;float on=smoothstep(.006,-.006,an-uArc);col=mix(col,mix(uA,vec3(1.),.25),bd*on);col+=uA*exp(-abs(r-.79)*16.)*on*.5;}
        float ink=smoothstep(.93,.965,r);col=mix(col,vec3(.012,.045,.04),ink*.92);float lip=smoothstep(.035,0.,abs(r-.905));col+=mix(vec3(.5,1.,.86),uA,.5)*lip*(.28+uH*.6+uOn*.5);
        float a=smoothstep(1.+aa,1.-aa,r);c=mix(c,vec4(col,1.),a);}
      o=c*uDim*smoothstep(0.,.12,uS);}`,
    /* 火花、水珠、氣泡 */
    bit: HEAD + `in vec4 k;in float ro;out vec4 o;void main(){vec2 q=gl_PointCoord*2.-1.;float c=cos(ro),s=sin(ro);q=mat2(c,-s,s,c)*q;float l=k.w-floor(k.w),t=floor(k.w);vec3 col=k.rgb;float r=length(q);
      if(t<.5){float a=exp(-r*r*3.5)*.55,x=max(0.,1.-abs(q.x)*abs(q.y)*60.)*exp(-r*3.4)*1.9;float b=clamp(a+x,0.,1.)*l;vec3 z=mix(col,vec3(1.),clamp(x*1.1,0.,1.));o=vec4(z*b,b*.72);}
      else if(t<1.5){q.y*=.82+.18*smoothstep(.2,-.9,q.x);r=length(q)*1.18;float a=smoothstep(1.,.9,r);vec3 z=mix(col,vec3(.02,.07,.05),smoothstep(.66,.82,r));z=mix(z,vec3(1.),smoothstep(.34,.22,length(q-vec2(-.28,-.34))));o=vec4(z*a,a)*smoothstep(0.,.25,l);}
      else{float a=smoothstep(1.,.92,r)*smoothstep(.68,.82,r);float h=smoothstep(.3,.18,length(q-vec2(-.34,-.36)));o=vec4(mix(col,vec3(1.),.35)*a+vec3(h*.9),max(a*.85,h*.9))*min(1.,l*2.);}}`,
    /* 角色：貼圖＋門那邊照過來的邊光＋變身時整個亮起來 */
    body: HEAD + `in vec2 v;in vec2 w;out vec4 o;uniform sampler2D uTex,uTex2;uniform vec2 uTx;uniform float uMix,uA,uRim,uFlash,uCold;uniform vec3 uC;
      void main(){vec4 c=texture(uTex,v);if(uMix>.001)c=mix(c,texture(uTex2,v),uMix);float m=1.;for(int i=0;i<8;i++){float a=float(i)*.7854;m=min(m,texture(uTex,v+vec2(cos(a),sin(a))*uTx*2.4).a);}
      float e=c.a*(1.-m);c.rgb+=uC*e*uRim;float lum=dot(c.rgb,vec3(.3,.6,.1));c.rgb=mix(c.rgb,vec3(lum)*vec3(.78,.9,1.02),uCold);c.rgb=mix(c.rgb,mix(uC,vec3(1.),.42+.5*uFlash)*c.a,uFlash);o=c*uA;}`,
  };
  /* 身體是一根會彎的桿子：uP 是支點（腳底，或被抓住的地方），往外每一點照弧線轉過去 */
  const BODY_VS = HEAD + `layout(location=0) in vec2 a;uniform vec4 uRect,uUv;uniform vec2 uView,uP,uAt;uniform float uH,uLean,uBend,uSq,uWave,uT,uBulge,uSc;out vec2 v;out vec2 w;
    void main(){v=uUv.xy+a*uUv.zw;vec2 p=uRect.xy+a*uRect.zw;float sy=1.+uSq,sx=1./sqrt(max(.3,sy));float h=(uP.y-p.y)/uH,x=(p.x-uP.x)*sx*(1.+uBulge*sin(3.1416*clamp(h,0.,1.)));h*=sy;
      float b=uBend,t0=uLean,t=t0+b*h+uWave*sin(h*5.+uT*7.)*h*.5;vec2 s;if(abs(b)<.002)s=vec2(sin(t0)*h,cos(t0)*h)*uH;else s=vec2(cos(t0)-cos(t0+b*h),sin(t0+b*h)-sin(t0))/b*uH;vec2 n=vec2(cos(t),sin(t));vec2 q=uP+vec2(s.x,-s.y)+n*x;q=uAt+(q-uAt)*uSc;w=q;vec2 c=q/uView*2.-1.;gl_Position=vec4(c.x,-c.y,0,1);}`;
  const BIT_VS = HEAD + "layout(location=0) in vec4 a;layout(location=1) in vec4 b;uniform vec2 uView;uniform float uD;out vec4 k;out float ro;void main(){k=b;ro=a.w;vec2 c=a.xy/uView*2.-1.;gl_Position=vec4(c.x,-c.y,0,1);gl_PointSize=a.z*uD;}";

  /* 面板那層液體（fx.js）共用的零件 */
  PR.glKit = { HEAD, NOISE, QUAD, BIT_VS, BIT: FS.bit, rgb: (c) => rgb(c), link(gl, vs, fs, name) { const mk = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; }, p = gl.createProgram(), v = mk(gl.VERTEX_SHADER, vs), f = mk(gl.FRAGMENT_SHADER, fs); gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) console.error("gl", name, gl.getProgramInfoLog(p), gl.getShaderInfoLog(v), gl.getShaderInfoLog(f)); const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0; for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name.replace(/\[0\]$/, "")] = gl.getUniformLocation(p, a.name); } return { p, u }; } };
  const rgb = (c) => (typeof c === "string" ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255) : c);
  PR.Stage = function (canvas, o) {
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: "low-power" }); if (!gl) return null;
    const W = o.w, H = o.h, C = { x: o.cx, y: o.cy }, mq = matchMedia("(prefers-reduced-motion: reduce)"), still = () => mq.matches; let D = 1, lost = false;
    const P = {};
    const prog = (k) => P[k] || (P[k] = PR.glKit.link(gl, k === "body" ? BODY_VS : k === "bit" ? BIT_VS : QUAD, FS[k], k));
    /* 四邊形、角色的網格（12×24）、火花 */
    const GX = 10, GY = 24, grid = [], ix = []; for (let y = 0; y <= GY; y++) for (let x = 0; x <= GX; x++) grid.push(x / GX, y / GY); for (let y = 0; y < GY; y++) for (let x = 0; x < GX; x++) { const i = y * (GX + 1) + x; ix.push(i, i + 1, i + GX + 1, i + 1, i + GX + 2, i + GX + 1); }
    const vao = (fn) => { const v = gl.createVertexArray(); gl.bindVertexArray(v); fn(); gl.bindVertexArray(null); return v; }, buf = (t, d) => { const b = gl.createBuffer(); gl.bindBuffer(t, b); gl.bufferData(t, d, gl.STATIC_DRAW); return b; };
    const qV = vao(() => { buf(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1])); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); });
    const gV = vao(() => { buf(gl.ARRAY_BUFFER, new Float32Array(grid)); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); buf(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ix)); });
    const MAXB = 420, bd = new Float32Array(MAXB * 8); let bB; const bV = vao(() => { bB = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bB); gl.bufferData(gl.ARRAY_BUFFER, bd.byteLength, gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16); });
    function tex(src, mip) {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); if (mip) gl.generateMipmap(gl.TEXTURE_2D); return t;
    }
    const bind = (t, n, u) => { gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(u, n); };
    let atlas = null, glow = null, gateT = null; const T = { a: rgb("#a7f52b"), b: rgb("#3f9a2a"), deep: rgb("#0a2f1c") };
    const pic = (u) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = u; });
    const ready = Promise.all([pic("/web/img/sprite-icons.webp"), pic("/web/img/sprite-glow.webp")]).then(([a, b]) => { if (a && b) { atlas = tex(a, true); glow = tex(b, true); } wake(); });

    /* ---------- 現在的樣子 ---------- */
    const S = { t: 0, gate: 0, gv: 0, gt: 0, goo: 0, bits: [], orbs: [], out: [], lean: 0, lv: 0, lt: 0, bend: 0, bv: 0, sq: 0, sv: 0, x: 0, xv: 0, xt: 0, y: 0, yv: 0, yt: 0, sc: 1, scv: 0, sct: 1, lx: 0, ly: 0, ex: 0, ey: 0, hang: 0, ht: 0, talk: 0, wave: 0, wt: 0, cold: 0, ct: 0, float: 0, flT: 0, flash: 0, mix: 0, blink: 0, sl: 0, mx: -999, my: -999 };
    let cast = null, now = "", prev = "", swap = 1, raf = 0, last = 0, quiet = 0, slow = false;
    const px = () => { const d = devicePixelRatio || 1; if (canvas.width !== Math.round(W * d) || canvas.height !== Math.round(H * d)) { canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); } D = d; };
    const q = (pr, x, y, w, h) => { gl.uniform4f(pr.u.uRect, x, y, w, h); gl.uniform2f(pr.u.uView, W, H); gl.bindVertexArray(qV); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };

    /* ---------- 火花 ---------- */
    function add(x, y, vx, vy, size, kind, life, col, g, sp) { if (S.bits.length >= MAXB || still()) return; S.bits.push({ x, y, vx, vy, size, kind, life, max: life, col, g: g == null ? 0 : g, r: Math.random() * 6.28, sp: sp || 0, d: 0.985 }); }
    const pick = (a) => a[(Math.random() * a.length) | 0], SPARK = [[1, 0.92, 0.55], [0.72, 1, 0.9], [0.9, 1, 0.5], [0.82, 0.7, 1]];
    function burst(x, y, n, kind, pow) {
      const p = pow || 1; for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = (40 + Math.random() * 190) * p; if (kind === "drop") add(x, y, Math.cos(a) * v * 1.25, Math.sin(a) * v * 1.25 - 90 * p, 4 + Math.random() * 8, 1, 0.36 + Math.random() * 0.34, T.a, 980); else if (kind === "bubble") add(x + (Math.random() - 0.5) * 22, y, (Math.random() - 0.5) * 26, -26 - Math.random() * 44, 6 + Math.random() * 11, 2, 0.9 + Math.random() * 0.8, [0.6, 1, 0.9], -18); else add(x, y, Math.cos(a) * v, Math.sin(a) * v, 9 + Math.random() * 17, 0, 0.35 + Math.random() * 0.55, pick(SPARK), 0, 4); } wake();
    }
    /* 門開著的時候，邊緣偶爾甩出一滴 */
    let dripT = 0; const gateR = () => [54 * S.gate, 76 * S.gate];

    /* ---------- 一格 ---------- */
    function step(dt) {
      if (!still()) S.t += dt; else { S.gate = S.gt; S.gv = 0; } const sp = (k, v, to, a, c) => { [S[k], S[v]] = M.spring(S[k], S[v], to, a, c, dt); };
      sp("gate", "gv", S.gt, S.gt > 0.5 ? 300 : 420, S.gt > 0.5 ? 21 : 40); if (S.gate < 0) { S.gate = 0; S.gv = 0; }
      sp("lean", "lv", S.lt + S.sl, 120, 9.5); sp("bend", "bv", -S.lv * 0.05 - S.lean * 0.35, 90, 6.4); sp("sq", "sv", 0, 250, 12.5); sp("x", "xv", S.xt, 210, 17); sp("y", "yv", S.yt, 240, 15); sp("sc", "scv", S.sct, 260, 17);
      const near = (k, to, sp_) => { S[k] = lerp(S[k], to, 1 - Math.exp(-dt * sp_)); }; near("ex", S.lx, 16); near("ey", S.ly, 16); near("hang", S.ht, 14); near("wave", S.wt, 8); near("cold", S.ct, 5); near("flash", 0, 9); S.lt *= Math.exp(-dt * 7); S.talk *= Math.exp(-dt * 11);
      near("float", S.flT, 2.5); if (swap < 1) { swap = Math.min(1, swap + dt / (S.swT || 0.13)); } if (S.blink > 0) S.blink = Math.max(0, S.blink - dt);
      const calmGate = S.gate > 0.01 && Math.abs(S.gate - S.gt) < 0.003 && Math.abs(S.gv) < 0.02; let live = Math.abs(S.gate - S.gt) > 0.003 || Math.abs(S.gv) > 0.02 || swap < 1 || S.flash > 0.01 || S.blink > 0 || S.wave > 0.01 || S.talk > 0.01 || S.float > 0.02 || S.flT > 0;
      for (const [a, b, e] of [["lean", "lv", 0.004], ["bend", "bv", 0.004], ["sq", "sv", 0.003], ["x", "xv", 0.15], ["y", "yv", 0.15], ["sc", "scv", 0.003]]) if (Math.abs(S[b]) > e * 9) live = true; if (Math.abs(S.ex - S.lx) > 0.01 || Math.abs(S.ey - S.ly) > 0.01 || Math.abs(S.x - S.xt) > 0.2 || Math.abs(S.y - S.yt) > 0.2 || Math.abs(S.hang - S.ht) > 0.01 || Math.abs(S.sc - S.sct) > 0.004 || Math.abs(S.lean - S.lt - S.sl) > 0.004 || Math.abs(S.cold - S.ct) > 0.01) live = true;
      for (const b of S.orbs) { b.wait -= dt; if (b.wait > 0) { live = true; continue; } const to = b.bye ? 0 : 1, was = b.h; if (b.bye) { b.s = Math.max(0, b.s - dt / 0.15); } else [b.s, b.v] = M.spring(b.s, b.v, to, b.ring ? 330 : 250, b.ring ? 23 : 19, dt); [b.h, b.hv] = M.spring(b.h, b.hv, b.on ? 1 : 0, 300, 20, dt); if (b.g < 1) b.g = Math.min(1, b.g + dt / 0.62); if (b.bye || b.g < 1 || b.pop || Math.abs(b.s - 1) > 0.004 || Math.abs(b.v) > 0.02 || Math.abs(b.h - was) > 0.002) live = true; if (b.pop) b.pop = Math.min(1, b.pop + dt / 0.2); const dx = S.mx - b.x, dy = S.my - b.y, d = Math.hypot(dx, dy) || 1, pull = S.mx < 0 ? 0 : Math.exp(-d / 70) * 0.13; b.px = lerp(b.px || 0, (dx / d) * pull * Math.min(1, d / 14), 1 - Math.exp(-dt * 14)); b.py = lerp(b.py || 0, (dy / d) * pull * Math.min(1, d / 14), 1 - Math.exp(-dt * 14)); }
      S.orbs = S.orbs.filter((b) => !(b.bye && b.s <= 0) && !(b.pop >= 1)); if (S.gate > 0.5 && (dripT -= dt) < 0 && !still()) { dripT = 0.1 + Math.random() * 0.22; const a = Math.random() * TAU, [rx, ry] = gateR(), x = C.x + Math.cos(a) * rx, y = C.y + S.y + Math.sin(a) * ry; const wet = Math.random() < 0.34, v = wet ? 120 : 52; add(x, y, Math.cos(a) * v - Math.sin(a) * v, Math.sin(a) * v + Math.cos(a) * v - (wet ? 50 : 0), 4 + Math.random() * 8, wet ? 1 : 0, wet ? 0.5 : 0.5 + Math.random() * 0.5, Math.random() < 0.5 ? [0.92, 1, 0.55] : T.a, wet ? 620 : 20, 3); }
      for (const p of S.bits) { p.life -= dt; p.vx *= p.d; p.vy = p.vy * p.d + p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.sp * dt; } S.bits = S.bits.filter((p) => p.life > 0); if (S.bits.length) live = true;
      S.goo = lerp(S.goo, S.orbs.some((b) => b.s < 0.9 && b.wait <= 0) ? 1 : 0, 1 - Math.exp(-dt * 20)); return live ? 2 : !still() && (calmGate || S.orbs.length) ? 1 : 0;
    }
    const where = (b) => { const [x, y] = M.fly(b.x - C.x, b.y - C.y, b.s), f = still() ? 0 : Math.min(1, b.s) * 1.1; return [C.x + x + Math.cos(S.t * 1.1 + b.seed * 7) * f * 0.6, C.y + y + (1 - Math.min(1, b.s)) * S.y + Math.sin(S.t * 1.5 + b.seed * 5) * f]; };
    function draw() {
      px(); gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); let p; const pose = cast && cast[now];
      if (pose) { const [, y, , h] = pose.rect, fy = C.y + y + h, lift = clamp(1 + (S.y - S.yt) / 60 - S.hang * 0.6, 0.15, 1.1), w = pose.shade || 46; p = prog("shade"); gl.useProgram(p.p); gl.uniform1f(p.u.uA, 0.42 * lift * (1 - S.gate * 0.35)); q(p, C.x + S.x - w * lift, fy + S.yt - 12, w * 2 * lift, 20); }
      if (S.gate > 0.004) { const [rx, ry] = [54, 76]; p = prog("gate"); gl.useProgram(p.p); gl.uniform1f(p.u.uT, S.t); gl.uniform1f(p.u.uOpen, S.gate); gl.uniform1f(p.u.uOn, gateT ? 1 : 0); gl.uniform3fv(p.u.uA, T.a); gl.uniform3fv(p.u.uB, T.b); gl.uniform3fv(p.u.uD, T.deep); if (gateT) bind(gateT, 0, p.u.uTex); q(p, C.x - rx * 1.42, C.y + S.y - ry * 1.42, rx * 2.84, ry * 2.84); }
      if (S.goo > 0.02 && S.gate > 0.1) {
        const balls = []; for (const b of S.orbs) if (b.wait <= 0 && b.s > 0.02 && b.s < 1.02) { const [x, y] = where(b), k = clamp(1.08 - b.s, 0, 1); balls.push(x, y, b.r * (0.62 + 0.42 * k)); if (balls.length < 69 && b.s < 0.9) { const m = b.s * 0.66, [fx, fy] = M.fly(b.x - C.x, b.y - C.y, m); balls.push(C.x + fx, C.y + fy, b.r * 0.78 * Math.sqrt(k)); } if (balls.length >= 69) break; }
        if (balls.length) { p = prog("goo"); gl.useProgram(p.p); const a = new Float32Array(72); a.set(balls.slice(0, 72)); gl.uniform3fv(p.u.uBall, a); gl.uniform1i(p.u.uN, balls.length / 3); gl.uniform2f(p.u.uC, C.x, C.y + S.y); gl.uniform2f(p.u.uE, 54 * S.gate, 76 * S.gate); gl.uniform1f(p.u.uT, S.t); gl.uniform1f(p.u.uK, S.goo); gl.uniform3fv(p.u.uA, T.a); gl.uniform3fv(p.u.uB, T.b); gl.uniform3fv(p.u.uD, T.deep); q(p, 0, 0, W, H); }
      }
      if (pose) figure(pose);
      if (atlas) for (const b of S.orbs) if (b.wait <= 0 && b.s > 0.02) {
        const [x, y] = where(b), pop = b.pop || 0, k = Math.min(1.25, b.s) * (1 + b.h * 0.15) * (1 - (b.down ? 0.1 : 0)) * (1 + pop * 0.5), R = b.r * k, sz = R * 1.62 * 2; p = prog("orb"); gl.useProgram(p.p); gl.uniform1f(p.u.uT, S.t); gl.uniform1f(p.u.uS, b.s); gl.uniform1f(p.u.uH, clamp(b.h, 0, 1.2)); gl.uniform1f(p.u.uOn, b.lit ? 1 : 0); gl.uniform1f(p.u.uDim, (b.dim && !b.on ? 0.82 : 1) * (1 - pop)); gl.uniform1f(p.u.uPx, sz * D); gl.uniform2f(p.u.uSeed, b.seed, b.seed * 1.7); gl.uniform3fv(p.u.uCol, b.col); gl.uniform3fv(p.u.uA, T.a);
        bind(atlas, 0, p.u.uIco); bind(glow, 1, p.u.uGlo); const i = PR.spAt(b.icon), [cw, ch] = PR.spGrid; gl.uniform4f(p.u.uCell, (i % cw) / cw, Math.floor(i / cw) / ch, 1 / cw, 1 / ch); const [a, gx, gy, gw, gh] = b.g < 1 ? M.gesture(ACT[b.icon], b.g) : [0, 0, 0, 1, 1], e = (a * Math.PI) / 180, c = Math.cos(e), s = Math.sin(e), iw = 1 / (Math.abs(gw) < 0.05 ? 0.05 : gw), ih = 1 / (Math.abs(gh) < 0.05 ? 0.05 : gh);
        gl.uniformMatrix2fv(p.u.uM, false, [c * iw, -s * ih, s * iw, c * ih]); gl.uniform2f(p.u.uOff, gx + b.px, gy + b.py); gl.uniform2f(p.u.uLook, b.px, b.py); gl.uniform1f(p.u.uG, b.g < 1 ? -0.4 + b.g * 2.4 : -9); gl.uniform1f(p.u.uArc, b.arc || 0); if (b.arc) gl.uniform4f(p.u.uCell, 0, 0, 0, 0); q(p, x - sz / 2, y - sz / 2, sz, sz);
      }
      if (S.bits.length) { let n = 0; for (const b of S.bits) { const l = clamp(b.life / b.max, 0, 0.999), i = n++ * 8; bd[i] = b.x; bd[i + 1] = b.y; bd[i + 2] = b.size * (b.kind === 0 ? 0.5 + l * 0.9 : 1); bd[i + 3] = b.kind === 1 ? Math.atan2(b.vy, b.vx) : b.r; bd[i + 4] = b.col[0]; bd[i + 5] = b.col[1]; bd[i + 6] = b.col[2]; bd[i + 7] = b.kind + l; } p = prog("bit"); gl.useProgram(p.p); gl.uniform2f(p.u.uView, W, H); gl.uniform1f(p.u.uD, D); gl.bindVertexArray(bV); gl.bindBuffer(gl.ARRAY_BUFFER, bB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, bd.subarray(0, n * 8)); gl.drawArrays(gl.POINTS, 0, n); }
      gl.bindVertexArray(null);
    }
    /* 角色：一個姿勢是一張貼圖（睜眼、閉眼、嘴形）＋分開的瞳孔 */
    function figure(pose) {
      const p = prog("body"); gl.useProgram(p.p); const br = Math.sin((S.t * TAU) / 3.6) * S.float, anchor = [C.x + S.x, C.y + S.y + br * 2.2];
      const layer = (ps, a, flash) => {
        const [x, y, w, h] = ps.rect, foot = anchor[1] + y + h, top = anchor[1] + y, hang = S.hang, py = lerp(foot, top + h * 0.2, hang);
        gl.uniform2f(p.u.uView, W, H); gl.uniform2f(p.u.uP, anchor[0], py); gl.uniform2f(p.u.uAt, anchor[0], anchor[1]); gl.uniform1f(p.u.uH, h); gl.uniform1f(p.u.uLean, S.lean * (1 - hang * 0.4)); gl.uniform1f(p.u.uBend, clamp(S.bend, -1.1, 1.1) * (1 + hang * 1.4)); gl.uniform1f(p.u.uSq, clamp(S.sq + br * 0.012 + S.talk * 0.035, -0.42, 0.42)); gl.uniform1f(p.u.uBulge, -S.sq * 0.25); gl.uniform1f(p.u.uWave, S.wave * 0.16); gl.uniform1f(p.u.uT, S.t); gl.uniform1f(p.u.uSc, S.sc);
        gl.uniform1f(p.u.uA, a); gl.uniform1f(p.u.uRim, S.gate * 0.95); gl.uniform1f(p.u.uFlash, flash); gl.uniform1f(p.u.uCold, S.cold * 0.55); gl.uniform3fv(p.u.uC, T.a); gl.uniform1f(p.u.uMix, 0);
        const mouth = ps.talk && (S.mouth > 0.55 ? ps.talk[2] : S.mouth > 0.16 ? ps.talk[1] : ps.talk[0]), t = S.blink > 0 && ps.shut ? ps.shut : mouth || ps.open; bind(t, 0, p.u.uTex); bind(t, 1, p.u.uTex2); gl.uniform2f(p.u.uTx, 1 / ps.tw, 1 / ps.th); gl.uniform4f(p.u.uUv, 0, 0, 1, 1); gl.uniform4f(p.u.uRect, anchor[0] + x, anchor[1] + y, w, h); gl.bindVertexArray(gV); gl.drawElements(gl.TRIANGLES, ix.length, gl.UNSIGNED_SHORT, 0);
        if (ps.eyes && !(S.blink > 0 && ps.shut)) { gl.uniform1f(p.u.uRim, 0); for (const e of ps.eyes) { bind(e.tex, 0, p.u.uTex); gl.uniform2f(p.u.uTx, 0, 0); gl.uniform4f(p.u.uRect, anchor[0] + e.x + S.ex * e.rx, anchor[1] + e.y + S.ey * e.ry, e.w, e.h); gl.drawElements(gl.TRIANGLES, ix.length, gl.UNSIGNED_SHORT, 0); } }
      };
      if (swap < 1 && S.hot && prev && cast[prev]) { const k = swap; if (k < 0.62) layer(cast[prev], clamp((0.62 - k) / 0.14, 0, 1), Math.min(1, k * 2.6)); if (k > 0.42) layer(pose, clamp((k - 0.42) / 0.14, 0, 1), clamp(1.5 - (k - 0.5) * 2, S.flash, 1)); } else layer(pose, 1, S.flash);  // 一般的換姿勢直接換格，靠身體那一下壓扁彈回來接起來
    }
    function tick(t) { raf = 0; if (lost) return; if (slow && last && t - last < 27) { raf = requestAnimationFrame(tick); return; } const dt = clamp(last ? (t - last) / 1000 : 0.016, 0.001, 0.05); last = t; const live = step(dt); draw(); slow = live === 1; if (live) { quiet = 0; raf = requestAnimationFrame(tick); } else if (quiet++ < 2) raf = requestAnimationFrame(tick); else last = 0; }
    function wake() { quiet = 0; slow = false; if (!raf && !lost) { last = 0; raf = requestAnimationFrame(tick); } }
    addEventListener("resize", wake); canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); lost = true; cancelAnimationFrame(raf); raf = 0; if (o.onlost) o.onlost(); });

    return {
      S, C, ready, tex, wake, burst, get busy() { return !!raf; }, get pose_() { return now; },
      theme(c, img) { for (const k of ["a", "b", "deep"]) if (c && c[k]) T[k] = rgb(c[k]); gateT = img ? tex(img) : null; wake(); },
      portal(on) { if (!!S.gt === !!on) return; S.gt = on ? 1 : 0; if (on && !still()) for (let i = 0; i < 20; i++) { const a = Math.random() * TAU, c = Math.cos(a), s = Math.sin(a), v = 190 + Math.random() * 260; add(C.x + c * 26, C.y + s * 38, c * v - s * 110, s * v + c * 110 - 90, 4 + Math.random() * 8, Math.random() < 0.6 ? 1 : 0, 0.34 + Math.random() * 0.36, Math.random() < 0.7 ? T.a : [0.94, 1, 0.6], 980, 3); } wake(); }, get gate() { return S.gate; },
      /* 一批玻璃球：已經在的留著（只更新），不在清單裡的收回去 */
      orbs(list) {
        const keep = new Map(S.orbs.filter((b) => !b.bye && !b.pop).map((b) => [b.id, b])); const next = [];
        for (const d of list) { const b = keep.get(d.id); if (b) { Object.assign(b, d, { col: rgb(d.tone) }); keep.delete(d.id); next.push(b); } else next.push(Object.assign({ s: 0, v: 0, h: 0, hv: 0, g: 1, seed: Math.random() * 9 + 1, wait: d.delay || 0 }, d, { col: rgb(d.tone), ...(still() ? { s: 1, wait: 0 } : {}) })); }
        for (const b of keep.values()) b.bye = true; S.orbs = [...S.orbs.filter((b) => b.bye || b.pop), ...next]; wake();
      },
      clear(id) { for (const b of S.orbs) { if (b.id === id && !b.bye) { b.pop = 0.001; const [x, y] = where(b); burst(x, y, 20, "spark", 1); burst(x, y, 7, "drop", 0.8); } else { b.bye = true; b.wait = 0; } } wake(); },
      hover(id) { for (const b of S.orbs) { const on = b.id === id; if (on && !b.on) { b.g = 0; const [x, y] = where(b); for (let i = 0; i < 7; i++) { const a = Math.random() * TAU; add(x + Math.cos(a) * b.r, y + Math.sin(a) * b.r, Math.cos(a) * 50, Math.sin(a) * 50 - 12, 7 + Math.random() * 10, 0, 0.3 + Math.random() * 0.4, pick(SPARK), 0, 4); } } b.on = on; } wake(); },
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
