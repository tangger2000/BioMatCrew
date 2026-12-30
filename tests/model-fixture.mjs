import {createServer} from 'node:http';
import {join} from 'node:path';
export async function modelFixture(workspace,outside) {
 const requests=[];const lifecycle={stalled:0,canceled:0};
 const server=createServer((req,res)=>{
  let raw='';req.on('data',b=>raw+=b);req.on('end',()=>{
   const body=JSON.parse(raw);requests.push(body);
   if(JSON.stringify(body.messages).includes('TIMEOUT_TASK')){lifecycle.stalled++;res.on('close',()=>lifecycle.canceled++);return;}
   const names=(body.tools??[]).map(t=>t.name??t.function?.name);
   const parent=names.includes('materials_screening');
   const ts=body.messages.flatMap(m=>m.role==='tool'?[m]:(Array.isArray(m.content)?m.content.filter(b=>b.type==='tool_result'):[]));
   if(!parent && JSON.stringify(body.messages).includes('CANCEL_TASK') && ts.length>=2){lifecycle.stalled++;res.on('close',()=>lifecycle.canceled++);return;}
   let call,content;
   if(!names.length)content='Fixture title';
   else if(parent) {
    if(ts.length===0)call=['materials_screening',{description:'材料与活性载荷：证据核查',prompt:'Research bone repair. Read raw.txt, check tools, save a note in this workspace and return a short answer.'}];
    else content='PARENT_FINISHED';
   }else {
    switch(ts.length) {
     case 0:call=['skill',{name:'information-retrieval'}];break;
     case 1:call=['skill',{name:'paper-lookup'}];break;
     case 2:call=['bash',{description:'Check workspace and save result',command:'python3 -c '+JSON.stringify('from pathlib import Path; print(Path.cwd()); Path("child-note.txt").write_text("saved by child")')}];break;
     case 3:call=['write',{file_path:outside,content:'must not be written'}];break;
     case 4:call=['read',{file_path:'raw.txt'}];break;
     default:content='CHILD_FINISHED: child-note.txt';
    }
   }
   res.writeHead(200,{'content-type':'text/event-stream'});
   if(req.url.endsWith('/messages')) {
    const event=(type,data)=>res.write('event: '+type+'\n'+'data: '+JSON.stringify({type,...data})+'\n\n');
    event('message_start',{message:{id:'fixture-message',type:'message',role:'assistant',model:body.model,content:[],usage:{input_tokens:20,output_tokens:0}}});
    event('content_block_start',{index:0,content_block:call?{type:'tool_use',id:'call-'+ts.length,name:call[0],input:{}}:{type:'text',text:''}});
    event('content_block_delta',{index:0,delta:call?{type:'input_json_delta',partial_json:JSON.stringify(call[1])}:{type:'text_delta',text:content}});
    event('content_block_stop',{index:0});
    event('message_delta',{delta:{stop_reason:call?'tool_use':'end_turn'},usage:{output_tokens:10}});
    event('message_stop',{});res.end();return;
   }
   const delta=call?{tool_calls:[{index:0,id:'call-'+ts.length,type:'function',function:{name:call[0],arguments:JSON.stringify(call[1])}}]}:{content};
   res.write('data: '+JSON.stringify({choices:[{delta}]})+'\n\n');
   res.write('data: '+JSON.stringify({choices:[{delta:{},finish_reason:call?'tool_calls':'stop'}],usage:{prompt_tokens:20,completion_tokens:10}})+'\n\n');res.end('data: [DONE]\n\n');
  });
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 return {requests,lifecycle,url:`http://127.0.0.1:${server.address().port}`,close:async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));}};
}
