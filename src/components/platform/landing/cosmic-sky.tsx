"use client";

import { useEffect, useRef } from "react";
import { canRender3d, runWhileVisible } from "./device-support";

const vertex = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
/* Blue light in dark dust: two slow volumes, one faint band across, and motes that drift with the scroll. */
const fragment = `precision highp float;uniform vec2 r;uniform float t,s;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
float fbm(vec2 p){float a=.5,v=0.;for(int i=0;i<4;i++){v+=a*n(p);p=p*2.03+17.;a*=.5;}return v;}
float motes(vec2 p,float k){vec2 i=floor(p),f=fract(p)-.5;float q=h(i+k);vec2 o=vec2(h(i+k+3.1),h(i+k+7.7))-.5;
return step(.9,q)*smoothstep(.09,.0,length(f-o*.7))*(.35+.65*sin(t*(.3+q)+q*40.)*.5+.3);}
void main(){vec2 p=(gl_FragCoord.xy-.5*r)/r.y;vec2 w=p-vec2(0.,s*.1);
float a=fbm(w*1.5+vec2(t*.014,-t*.01)),b=fbm(w*2.4+a*1.8-t*.012);
vec3 c=mix(vec3(.010,.018,.040),vec3(.020,.046,.108),a);
float side=.62*cos(s*.55);
vec2 l=(p-vec2(side+.05*sin(t*.13),.1))*vec2(.95,1.35);
c+=vec3(.045,.200,.60)*exp(-2.7*dot(l,l))*(.34+1.15*b*b);
vec2 m=(p-vec2(-side,-.5))*vec2(.8,1.5);c+=vec3(.026,.095,.32)*exp(-2.6*dot(m,m))*(.3+a);
float d=dot(p,vec2(.42,-.9))+.16*sin(t*.05)+.1*a;c+=vec3(.03,.10,.26)*exp(-90.*d*d)*b*.8*smoothstep(-.9,.6,p.x*sign(side));
c+=vec3(.45,.64,1.)*(motes(w*13.+vec2(t*.05,0.),1.)*.32+motes(w*24.+vec2(-t*.04,t*.03),5.)*.2);
c+=(h(gl_FragCoord.xy+t)-.5)/160.;gl_FragColor=vec4(c,1.);}`;

/** The space behind the whole homepage. Its CSS gradient is the picture; WebGL draws over it on capable computers. */
export default function CosmicSky() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    if (!element || !canRender3d()) return;
    const gl = element.getContext("webgl", { alpha: false, antialias: false, depth: false, powerPreference: "low-power" });
    if (!gl) return;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type);
      if (!shader) return;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.bindAttribLocation(program, 0, "p");
    gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);
    const [size, time, scroll] = ["r", "t", "s"].map((name) => gl.getUniformLocation(program, name));
    // Everything here is soft, so half the pixels at half the frame rate look the same.
    const fit = () => {
      element.width = Math.max(2, Math.round(element.clientWidth * 0.5));
      element.height = Math.max(2, Math.round(element.clientHeight * 0.5));
      gl.viewport(0, 0, element.width, element.height);
      gl.uniform2f(size, element.width, element.height);
    };
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(element);
    let odd = false;
    const stop = runWhileVisible(element, (seconds) => {
      odd = !odd;
      if (odd) return;
      gl.uniform1f(time, seconds);
      gl.uniform1f(scroll, window.scrollY / window.innerHeight);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      element.dataset.ready = "true";
    });
    return () => { stop(); resize.disconnect(); };
  }, []);
  return <div className="ld-sky" aria-hidden="true"><canvas ref={canvas} /></div>;
}
