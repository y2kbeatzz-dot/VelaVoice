const {app,BrowserWindow,ipcMain}=require('electron');const dgram=require('node:dgram');const path=require('node:path');const net=require('node:net');
function oscString(s){const b=Buffer.from(s+'\0');return Buffer.concat([b,Buffer.alloc((4-b.length%4)%4)])}
function packet(s){return Buffer.concat([oscString('/chatbox/input'),oscString(',sTF'),oscString(s)])}
let last=0;
ipcMain.handle('send',async(e,host,port,message)=>{if(!net.isIPv4(host)||!Number.isInteger(port)||port<1||port>65535||typeof message!=='string'||!message.trim()||Array.from(message).length>144||message.includes('\0'))throw Error('Check IPv4, port and message (1–144 characters).');if(Date.now()-last<1500)throw Error('Please wait before sending again.');last=Date.now();const sock=dgram.createSocket('udp4');try{await new Promise((resolve,reject)=>sock.send(packet(message),port,host,err=>err?reject(err):resolve()));return 'Sent to network; check VRChat.'}finally{sock.close()}});
app.whenReady().then(()=>{const w=new BrowserWindow({width:940,height:760,webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});w.webContents.setWindowOpenHandler(()=>({action:'deny'}));w.webContents.on('will-navigate',e=>e.preventDefault());w.loadFile('index.html')});app.on('window-all-closed',()=>app.quit());

ipcMain.handle('discover', async()=> {
 const {Bonjour}=require('bonjour-service'); const bonjour=new Bonjour(); const found=new Map();
 const browser=bonjour.find({type:'oscjson',protocol:'tcp'},service=>{
 if(!/^VRChat/i.test(service.name))return;
 for(const address of service.addresses||[]){if(net.isIPv4(address)&&!address.startsWith('127.'))found.set(address,{name:service.name,host:address,port:9000});}
 });
 try{await new Promise(resolve=>setTimeout(resolve,4500));return [...found.values()];}finally{browser.stop();bonjour.destroy();}
});

const {createFeed}=require('./discord-media.cjs');
let feed;
ipcMain.handle('media',()=>{
  if(!feed)feed=createFeed({token:process.env.VELA_DISCORD_BOT_TOKEN,userId:process.env.VELA_DISCORD_USER_ID,guildId:process.env.VELA_DISCORD_SERVER_ID});
  feed.start();return feed.get();
});
ipcMain.handle('stop-media',()=>{feed?.close();feed=undefined});
app.on('before-quit',()=>feed?.close());
