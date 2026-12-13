import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--ignore-gpu-blocklist','--disable-gpu-sandbox'] });
try {
 const page = await browser.newPage({viewport:{width:480,height:640}, reducedMotion:'reduce'});
 const errors=[];
 page.on('pageerror', e=>{console.log(e);errors.push(String(e))});
 page.on('console', m=>{if(m.type()==='error')errors.push(m.text())});
 await page.goto((process.env.BASE || 'http://127.0.0.1:8080')+'/atlas/');
 console.log(await page.evaluate(()=>[document.querySelector('#gpu-message').textContent,!!document.createElement('canvas').getContext('webgl2')]));
 for(let i=1;i<=50;i++){
   const id=String(i).padStart(2,'0');
   await page.evaluate(id=>location.hash='study-'+id,id);
   await page.waitForFunction(id=>document.querySelector('#index-number').textContent===id && document.querySelector('#gpu-message').hidden,id,{timeout:20000});
   const result=await page.evaluate(()=>{
    const canvas=document.querySelector('#canvas'),gl=canvas.getContext('webgl2');
    const bar=document.querySelector('#parameter');
    bar.value=bar.max;bar.dispatchEvent(new Event('input'));
    const scrub=document.querySelector('#scrub');
    scrub.value='3';scrub.dispatchEvent(new Event('input'));
    return new Promise(resolve=>requestAnimationFrame(()=>{
     const program=gl.getParameter(gl.CURRENT_PROGRAM);
     const pixels=new Uint8Array(canvas.width*canvas.height*4);
     gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
     const varied=pixels.some((v,i)=>v!==pixels[i%4]);
     const param=gl.getUniformLocation(program,'uParam');
     resolve([gl.getError(),gl.getUniform(program,gl.getUniformLocation(program,'uTime')),Number(scrub.value),varied,param?gl.getUniform(program,param):null,Number(bar.value)]);
    }));
   });
   assert.equal(result[0],0);
   assert.equal(result[2],3);
   assert.ok(result[3],'Expected a visible experiment '+id);
   if(result[4]!==null)assert.ok(Math.abs(result[4]-result[5])<Math.max(1,Math.abs(result[5]))*1e-5);
   if(result[1]!==null)assert.equal(result[1],3);
   console.log(id,await page.title(), result[1]);
 }
 assert.deepEqual(errors,[]);
} finally { await browser.close(); }
