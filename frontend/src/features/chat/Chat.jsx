import React,{useEffect,useRef,useState} from 'react';
import {ArrowUpRight,History,Plus,RotateCcw,Send,Sparkles,Trash2,X} from 'lucide-react';
import {money} from '../../../../shared/contracts/index.mjs';
import {api,tryUrl,trySetUrl} from '../../app/api.js';
import {IconButton,Link} from '../../components/ui/index.jsx';
const DEFAULT_PROMPTS=['Phối set đi làm dưới 1,2 triệu','Mình cao 1m70 nặng 62kg mặc gì?','Áo giá trên 500k','Đồ đi chơi giá rẻ nhất'];

function buildPrompts({page,productId,products,session,messages}) {
  const currentProduct=productId?products?.[productId]:null;
  const lastAssistant=[...messages].reverse().find(m=>m.role==='assistant');
  const cartCategories=[...new Set((session?.cart?.items||[]).map(i=>i.product?.category).filter(Boolean))];
  const hwPrompt=session?.profile?.height&&session?.profile?.weight
    ? `Mình cao ${session.profile.height}cm nặng ${session.profile.weight}kg mặc gì hợp?`
    : 'Mình cao 1m70 nặng 62kg mặc gì?';
  if(page==='fitting') {
    return ['Nhận xét set đang thử hiện tại','Đổi áo/quần khác cho hợp hơn','Set này có ưu đãi combo không?'];
  }
  if(currentProduct && !lastAssistant?.cards?.length) {
    return [`Mình mặc ${currentProduct.name} size nào?`,'Mẫu này phối với đồ gì đẹp?','Tìm mẫu tương tự giá mềm hơn'];
  }
  if(lastAssistant?.cards?.length) {
    const base=['Còn mẫu nào khác không?','Món đầu tiên còn size nào?','Tìm mẫu giá rẻ hơn'];
    return cartCategories.length===1?['Gợi ý thêm món để giảm 5% combo',...base.slice(0,2)]:base;
  }
  if(cartCategories.length===1) {
    return ['Gợi ý thêm món để giảm 5% combo',hwPrompt,'Phối set đi làm dưới 1,2 triệu'];
  }
  return [DEFAULT_PROMPTS[0],hwPrompt,DEFAULT_PROMPTS[2],DEFAULT_PROMPTS[3]];
}

async function readSseChat(payload, onDelta) {
  const response = await fetch('/api/chat/stream', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const contentType = response.headers.get('content-type') || '';
  if (!response.ok || !contentType.includes('text/event-stream') || !response.body) {
    const err = await response.json().catch(() => ({ message: 'Không thể kết nối AI Stylist.' }));
    throw new Error(err.message || 'Không thể kết nối AI Stylist.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalResult = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split(/\r?\n\r?\n/);
    buffer = frames.pop() ?? '';
    for (const frame of frames) {
      let eventName = 'message';
      let dataStr = '';
      for (const line of frame.split(/\r?\n/)) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      const parsed = JSON.parse(dataStr);
      if (eventName === 'delta' && parsed.delta) onDelta(parsed.delta);
      else if (eventName === 'error') throw new Error(parsed.message || 'Có lỗi xảy ra.');
      else if (eventName === 'done') finalResult = parsed;
    }
  }
  if (!finalResult) throw new Error('Luồng phản hồi bị gián đoạn.');
  return finalResult;
}

export function Chat({open,setOpen,session,products,navigate,page,productId,outfitIds}) {
  const [messages,setMessages]=useState([]),[value,setValue]=useState(''),[pending,setPending]=useState(''),[streamText,setStreamText]=useState(''),[error,setError]=useState('');
  const [activeConvId,setActiveConvId]=useState(''),[conversations,setConversations]=useState([]),[showThreads,setShowThreads]=useState(false);
  const bottom=useRef(null), identity=useRef(''), sending=useRef(false);

  useEffect(()=>{
    let active=true;
    const convId=session?.conversationId||'';
    identity.current=convId;
    setActiveConvId(convId);
    setMessages([]);setConversations([]);setShowThreads(false);setPending('');setStreamText('');setError('');sending.current=false;
    if(convId){
      Promise.all([
        api('/conversations/'+convId).catch(()=>({messages:[]})),
        api('/conversations').catch(()=>({conversations:[]})),
      ]).then(([conv,list])=>{
        if(!active)return;
        setMessages(conv.messages||[]);
        if(Array.isArray(list.conversations))setConversations(list.conversations);
        if(list.activeConversationId){setActiveConvId(list.activeConversationId);identity.current=list.activeConversationId;}
      });
    }
    return()=>{active=false;};
  },[session?.conversationId]);

  useEffect(()=>{if(open)bottom.current?.scrollIntoView({block:'nearest'});},[messages,pending,streamText,open]);

  async function send(message) {
    const text=message.trim(), id=identity.current;
    if(!text||!session||sending.current)return;
    sending.current=true;setShowThreads(false);setValue('');setPending(text);setStreamText('');setError('');
    try{
      const result=await readSseChat({message:text,page,productId,outfitIds},chunk=>{
        if(id===identity.current)setStreamText(prev=>prev+chunk);
      });
      if(id===identity.current){
        setMessages(result.messages||[]);
        if(result.conversationId){setActiveConvId(result.conversationId);identity.current=result.conversationId;}
        if(Array.isArray(result.conversations))setConversations(result.conversations);
      }
    }
    catch(e){if(id===identity.current){setError(e.message);setValue(text);}}
    finally{if(id===identity.current){sending.current=false;setPending('');setStreamText('');}}
  }

  async function createNewChat() {
    const id=identity.current;
    if(!session||sending.current)return;
    sending.current=true;setError('');
    try{
      const result=await api('/conversations','POST');
      if(id===identity.current){
        identity.current=result.conversationId;
        setActiveConvId(result.conversationId);
        setMessages(result.messages||[]);
        if(Array.isArray(result.conversations))setConversations(result.conversations);
        setShowThreads(false);setValue('');
      }
    }
    catch(e){if(id===identity.current)setError(e.message);}
    finally{sending.current=false;}
  }

  async function switchChat(convId) {
    const id=identity.current;
    if(!convId||sending.current)return;
    if(convId===activeConvId){setShowThreads(false);return;}
    sending.current=true;setError('');
    try{
      const result=await api('/conversations/'+convId+'/activate','POST');
      if(id===identity.current){
        identity.current=result.conversationId;
        setActiveConvId(result.conversationId);
        setMessages(result.messages||[]);
        if(Array.isArray(result.conversations))setConversations(result.conversations);
        setShowThreads(false);
      }
    }
    catch(e){if(id===identity.current)setError(e.message);}
    finally{sending.current=false;}
  }

  async function deleteChat(convId) {
    if(!convId||sending.current)return;
    sending.current=true;setError('');
    try{
      const result=await api('/conversations/'+convId+'?remove=1','DELETE');
      if(result.conversationId){
        identity.current=result.conversationId;
        setActiveConvId(result.conversationId);
        if(Array.isArray(result.messages))setMessages(result.messages);
      }
      if(Array.isArray(result.conversations))setConversations(result.conversations);
    }
    catch(e){setError(e.message);}
    finally{sending.current=false;}
  }

  async function resetChat() {
    const targetId=activeConvId||identity.current;
    if(!targetId||sending.current)return;
    sending.current=true;setError('');
    try{
      const result=await api('/conversations/'+targetId,'DELETE');
      if((activeConvId||identity.current)===targetId){
        setMessages(result.messages||[]);
        if(Array.isArray(result.conversations))setConversations(result.conversations);
        setValue('');
      }
    }
    catch(e){setError(e.message);}
    finally{sending.current=false;}
  }

  const quickPrompts=buildPrompts({page,productId,products,session,messages});
  return <div className="chat-widget">
    {open&&<section className="chat-panel" aria-label="FORME Stylist">
      <div className="chat-header"><span className="chat-spark"><Sparkles size={21}/></span><div><strong>FORME Stylist</strong><small>{session?.profile?`Hồ sơ: ${session.profile.height} cm · ${session.profile.weight} kg`:session?.settings?.stylist==='llm'?'Trợ lý thời trang AI':'Tư vấn theo danh mục'}</small></div><div className="chat-actions"><IconButton label="Lịch sử hội thoại" onClick={()=>setShowThreads(v=>!v)} disabled={!!pending}><History size={17}/></IconButton><IconButton label="Đoạn chat mới" onClick={createNewChat} disabled={!!pending||!messages.length}><Plus size={18}/></IconButton><IconButton label="Làm mới đoạn chat" onClick={resetChat} disabled={!!pending||!messages.length}><RotateCcw size={17}/></IconButton><IconButton label="Đóng Stylist" onClick={()=>setOpen(false)}><X size={20}/></IconButton></div></div>
      {showThreads&&<div className="chat-threads" role="region" aria-label="Lịch sử đoạn chat">
        <div className="chat-threads-head"><strong>Các đoạn hội thoại ({conversations.length})</strong><button type="button" className="text-button" onClick={createNewChat}>+ Tạo mới</button></div>
        {conversations.map(c=><div key={c.id} className={'chat-thread-row '+(c.id===activeConvId?'active':'')}><button type="button" className="chat-thread-item" onClick={()=>switchChat(c.id)}><span>{c.title||'Đoạn chat mới'}</span><small>{c.messageCount} tin</small></button><button type="button" className="chat-thread-del" title="Xóa cuộc trò chuyện" aria-label="Xóa cuộc trò chuyện" disabled={conversations.length<=1&&c.messageCount===0} onClick={()=>deleteChat(c.id)}><Trash2 size={14}/></button></div>)}
      </div>}
      <div className="chat-messages" role="log" aria-label="Hội thoại">
        <p className="chat-bubble assistant">Chào bạn! Hôm nay bạn muốn mặc gì?</p>
        {messages.map(m=>{const validCards=(m.cards||[]).filter(c=>products[c.productId]);return <div key={m.id} className={'chat-message '+m.role}><p className={'chat-bubble '+m.role}>{m.text}</p>
          {validCards.map(c=>{const p=products[c.productId], reason=c.reason||p.badge;return <article className="chat-product" key={c.productId}><img src={p.image} alt=""/><div><strong>{p.name}</strong><small>{money(p.price)}{c.recommendedSize&&` · Size ${c.recommendedSize}`}</small>{reason&&<span className="chat-product-reason">{reason}</span>}<Link className="text-button" to={tryUrl(p.id)} navigate={navigate} onClick={()=>setOpen(false)}>Thử ngay <ArrowUpRight size={13}/></Link></div></article>;})}
          {validCards.length>=2&&<Link className="btn btn-outline" style={{marginTop:'6px',fontSize:'12px',padding:'6px 10px'}} to={trySetUrl(validCards.map(c=>c.productId))} navigate={navigate} onClick={()=>setOpen(false)}><Sparkles size={13}/> Phối cả set này ({validCards.length} món)</Link>}</div>;})}
        {pending&&<><p className="chat-bubble user">{pending}</p><p className={'chat-bubble assistant'+(streamText?'':' muted')}>{streamText||'AI đang soạn tin nhắn…'}</p></>}
        {error&&<p className="error" role="alert">{error}</p>}<div ref={bottom}/>
      </div>
      <div className="chat-prompts">{quickPrompts.map(p=><button key={p} onClick={()=>send(p)} disabled={!!pending}>{p}</button>)}</div>
      <form className="chat-compose" onSubmit={e=>{e.preventDefault();send(value);}}><input aria-label="Tin nhắn Stylist" placeholder="Hỏi Stylist…" maxLength={500} value={value} onChange={e=>setValue(e.target.value)}/><button className="icon-btn" aria-label="Gửi tin nhắn" title="Gửi tin nhắn" disabled={!value.trim()||!!pending}><Send size={18}/></button></form>
    </section>}
    <button className="chat-toggle" onClick={()=>setOpen(v=>!v)} aria-label={open?'Thu gọn Stylist':'Mở AI Stylist'} aria-expanded={open} title="FORME Stylist">{open?<X size={21}/>:<Sparkles size={21}/>} <span>{open?'Thu gọn':'AI Stylist'}</span></button>
  </div>;
}
