import {chromium} from 'playwright';
const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
try {
 const page=await browser.newPage();
 await page.goto((process.env.BASE||'http://127.0.0.1:8080')+'/studio.html');
 const report=await page.evaluate(async()=>{
   const {tools}=await import('/graphics/tools.js');
   let count=0;
   const errors=[];
   for (const [name,load] of Object.entries(tools)){
     try{await load();count++}catch(e){errors.push([name,e.message])}
   }
   return {count,errors};
 });
 console.log(report);
 if(report.errors.length || report.count!==506)process.exitCode=1;
}finally{await browser.close()}
