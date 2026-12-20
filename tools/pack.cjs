// node tools/pack.cjs after installing ktx-parse@1.0.0 and dxt-js@0.0.3
const fs=require('node:fs'),ktx=require('ktx-parse'),bc=require('dxt-js');
for(const name of fs.readdirSync('assets/surfaces').filter(n=>n.endsWith('.raw'))){
 const base='assets/surfaces/'+name;
 let data=fs.readFileSync(base);
 const k=ktx.createDefaultContainer();
 k.vkFormat=ktx.VK_FORMAT_BC3_UNORM_BLOCK;
 k.pixelWidth=k.pixelHeight=256;
 Object.assign(k.dataFormatDescriptor[0],{colorModel:130,transferFunction:1,
    texelBlockDimension:[3,3,0,0],bytesPlane:[16,0,0,0,0,0,0,0],
    samples:[15,0].map((channelType,i)=>({bitOffset:i*64,bitLength:63,channelType,
    samplePosition:[0,0,0,0],sampleLower:0,sampleUpper:4294967295}))});
 for(let w=256;w>=1;w/=2){
   const levelData=Uint8Array.from(bc.compress(data,w,w,bc.flags.DXT5|bc.flags.ColourClusterFit));
   k.levels.push({levelData,uncompressedByteLength:levelData.length});
   if(w===1)break;
   const next=new Uint8Array(w*w);
   for(let y=0;y<w;y+=2)for(let x=0;x<w;x+=2)for(let c=0;c<4;c++){
     const i=4*(w*y+x)+c;
     next[w*y+2*x+c]=Math.round((data[i]+data[i+4]+data[i+4*w]+data[i+4*w+4])/4);
   }
   data=next;
 }
 const file=ktx.write(k);
 if(ktx.read(file).levels.length!==9)throw Error(name);
 fs.writeFileSync(base.replace('.raw','.ktx2'),file);
 fs.unlinkSync(base);
}
