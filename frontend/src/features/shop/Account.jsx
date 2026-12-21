import React,{useEffect,useRef,useState} from 'react';
import {ArrowLeft, ArrowRight, Bookmark, Check, ChevronRight, ExternalLink, Eye, EyeOff, KeyRound, LogOut, MailCheck, MapPin, Minus, PackageCheck, Pencil, Plus, Ruler, Shield, ShoppingBag, Trash2, Truck, UserPlus, UserRound} from 'lucide-react';
import {INTERNAL_ROLES,ROLE_LABELS,canManageAccounts,canManageStore,categoryNames,COMBO_DISCOUNT_RATE,fitSize,genders,isAnyAdmin,isStoreOwner,isTechAdmin,measurements,money,normalizeRole,productTotalStock,sampleProfile,sizeGuide,styles,faceShapes,tones} from '../../../../shared/contracts/index.mjs';
import {api,tryUrl} from '../../app/api.js';
import {Dialog,Empty,IconButton,Link} from '../../components/ui/index.jsx';

const ORDER_STEPS = [
  { key: 'placed', label: 'Đã đặt' },
  { key: 'confirmed', label: 'Đã xác nhận' },
  { key: 'shipped', label: 'Đang giao' },
  { key: 'delivered', label: 'Đã giao' },
];
const orderStepIndex = status => ({ pending_payment: 0, confirmed: 1, shipped: 2, delivered: 3 }[status] ?? 0);
function OrderStepper({ status }) {
  const idx = orderStepIndex(status);
  return <ol className="order-stepper" aria-label="Tiến trình đơn hàng">
    {ORDER_STEPS.map((st, i) => <li key={st.key} className={`order-step${i < idx ? ' is-done' : i === idx ? ' is-current' : ''}`}>
      <span className="order-dot">{i <= idx ? <Check size={11}/> : i + 1}</span>
      <span>{st.label}</span>
    </li>)}
  </ol>;
}
const ORDER_STATUS_TEXT = {
  pending_payment: 'Chờ thanh toán',
  confirmed: 'Đã xác nhận',
  cancelled: 'Đã hủy',
  shipped: 'Đang giao hàng',
  delivered: 'Đã giao',
};
const PAYMENT_STATUS_TEXT = {
  unpaid: 'Chưa thanh toán',
  processing: 'Đang trong giao dịch',
  paid: 'Đã thanh toán',
  failed: 'Lỗi giao dịch',
};
const formatDeliveryDate = iso => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('/') : 'Dự kiến 3 ngày tới');
const formatOrderTime = iso => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = n => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())} · ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
};
const cleanEnv = v => String(v || '').trim().replace(/^["'<]+|["'>]+$/g, '');
const buildPaymentQrUrl = order => {
  const bank = cleanEnv(import.meta.env.VITE_PAYMENT_BANK) || 'MB';
  const account = cleanEnv(import.meta.env.VITE_PAYMENT_ACCOUNT) || '0901234567';
  const name = cleanEnv(import.meta.env.VITE_PAYMENT_NAME) || 'FORME STUDIO';
  const info = `FORME ${order.orderId.slice(0, 8).toUpperCase()}`;
  return `https://img.vietqr.io/image/${encodeURIComponent(bank)}-${encodeURIComponent(account)}-compact2.png?amount=${order.total}&addInfo=${encodeURIComponent(info)}&accountName=${encodeURIComponent(name)}`;
};
const cancelBtnStyle = cancelled => ({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '8px 16px',
  borderRadius: '4px',
  fontWeight: 600,
  fontSize: '0.88rem',
  border: cancelled ? '1px solid #d1d5db' : '1px solid #dc2626',
  background: cancelled ? '#f3f4f6' : '#fff',
  color: cancelled ? '#9ca3af' : '#dc2626',
  cursor: cancelled ? 'not-allowed' : 'pointer',
});

export function TonePicker({value,onChange}) {
  return <div className="tone-field"><span>Tông da <small>{tones[value].name}</small></span><div className="swatches">{tones.map((t,i)=><button key={t.name} type="button" style={{'--tone':t.color}} aria-label={t.name} title={t.name} aria-pressed={i===value} onClick={()=>onChange(i)}>{i===value&&<Check size={15}/>}</button>)}</div></div>;
}
export function Measurements({profile,change,sliders=false,keys=['height','weight']}) {
  const entries = keys ? Object.entries(measurements).filter(([k]) => keys.includes(k)) : Object.entries(measurements);
  return <div className={sliders?'measurements sliders':'measurements numeric'}>{entries.map(([key,[label,min,max,unit]])=><label key={key}>
    <span>{label}{sliders&&<output>{profile[key]} {unit}</output>}</span>
    <input aria-label={label} type={sliders?'range':'number'} min={min} max={max} placeholder={sliders?undefined:min+'–'+max} required value={profile[key]} onChange={e=>change(key,e.target.value===''?'':Number(e.target.value))}/>
    {!sliders&&<small>{unit}</small>}
  </label>)}</div>;
}
function ProfileForm({initialProfile,save,skip,children}) {
  const [profile,setProfile]=useState(()=>({...sampleProfile,...(skip?{height:'',weight:''}:{}),...initialProfile}));
  const [busy,setBusy]=useState(''),[error,setError]=useState('');
  const change=(key,value)=>setProfile(current=>({...current,[key]:value}));
  async function submit(action) {
    if (busy) return;
    setBusy(action);
    setError('');
    try {
      if (action==='skip') await skip();
      else await save(profile);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy('');
    }
  }
  return <form className="form-stack" onSubmit={event=>{event.preventDefault();submit('save');}} aria-busy={Boolean(busy)}>
    <div className="tone-field">
      <span>Giới tính ưu tiên <small>{profile.gender?genders[profile.gender]:'Tất cả'}</small></span>
      <div className="segmented" role="group" aria-label="Giới tính ưu tiên">
        {Object.entries(genders).map(([key,label])=><button key={key} type="button" style={{flex:1}} className={profile.gender===key?'current':''} aria-pressed={profile.gender===key} onClick={()=>change('gender',profile.gender===key?'':key)}>{label}</button>)}
      </div>
    </div>
    <Measurements profile={profile} change={change} keys={['height','weight']}/>
    <TonePicker value={profile.tone} onChange={v=>change('tone',v)}/>
    <div className="form-stack profile-preferences">
      <label>Phong cách yêu thích<select value={profile.style} onChange={event=>change('style',event.target.value)}><option value="">Chưa chọn</option>{Object.entries(styles).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <label><span>Dáng mặt <small>(tùy chọn)</small></span><select value={profile.faceShape} onChange={event=>change('faceShape',event.target.value)}><option value="">Chưa chọn</option>{Object.entries(faceShapes).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    </div>
    {error&&<p role="alert" className="error">{error}</p>}
    <button type="submit" className={skip?'auth-btn auth-btn--primary':'btn btn-primary'} disabled={Boolean(busy)}>
      {busy==='save'?'Đang lưu…':skip?'Lưu và vào cửa hàng':'Lưu hồ sơ'} <ArrowRight size={17}/>
    </button>
    {skip&&<button type="button" className="text-button" disabled={Boolean(busy)} onClick={()=>submit('skip')}>{busy==='skip'?'Đang tiếp tục…':'Để sau'}</button>}
    {children}
  </form>;
}
export function ProfileDialog({session,close,navigate,save}) {
  return <Dialog title="Hồ sơ vóc dáng" eyebrow="FORME° PROFILE" close={close}>
    <ProfileForm initialProfile={session.profile} save={async profile=>{await save(profile);close();}}>
      <Link className="text-button center" to={tryUrl()} navigate={navigate} onClick={close}>Mở phòng thử đồ</Link>
    </ProfileForm>
  </Dialog>;
}
export function ProfileSetup({session,save,skip}) {
  return <main className="auth-layout profile-setup">
    <div className="brandside" aria-hidden="true">
      <img className="brandside__photo" src="/images/studio.jpg" alt=""/>
      <div className="brandside__scrim"/>
      <p className="brandside__title">Chọn đúng size ngay từ lần đầu.</p>
    </div>
    <section className="formside" aria-labelledby="setup-title">
      <div className="form-col">
        <div className="setup-header">
          <div className="auth-wordmark" aria-label="FORME Studio"><strong>FORME<span>°</span></strong></div>
          <span><Check size={16}/> Đã tạo tài khoản</span>
        </div>
        <h1 className="auth-form-title" id="setup-title">Hồ sơ vóc dáng</h1>
        <p className="setup-intro">Chào {session.user.name}! Nhập số đo để FORME gợi ý kích cỡ và trang phục phù hợp với bạn.</p>
        <ProfileForm initialProfile={session.profile} save={save} skip={skip}/>
        <p className="setup-hint">Bạn có thể cập nhật hồ sơ bất cứ lúc nào trong <strong>Tài khoản</strong>.</p>
      </div>
    </section>
  </main>;
}
export function SizeDialog({product:initialProduct,profile,close,navigate,add,showTry=true}) {
  const [p,setProduct]=useState(initialProduct);
  const recommended=fitSize(p,profile);
  const firstInStock=Object.keys(sizeGuide).find(s=>(p.stock?.[s]??0)>0)||'';
  const [size,setSize]=useState((recommended&&(p.stock?.[recommended]??0)>0?recommended:firstInStock)||''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    api('/products/'+initialProduct.id).then(r=>{
      if(!active||!r?.product)return;
      setProduct(r.product);
      setSize(cur=>{
        if(cur&&(r.product.stock?.[cur]??0)>0)return cur;
        const rec=fitSize(r.product,profile);
        if(rec&&(r.product.stock?.[rec]??0)>0)return rec;
        return Object.keys(sizeGuide).find(s=>(r.product.stock?.[s]??0)>0)||'';
      });
    }).catch(()=>{});
    return()=>{active=false;};
  },[initialProduct.id,profile]);
  const totalStock=productTotalStock(p), soldOut=totalStock<=0, selectedQty=size?(p.stock?.[size]??0):0;
  return <Dialog title={p.name} close={close} eyebrow={categoryNames[p.category]}><div className="size-product"><img src={p.image} alt={p.name}/><div><strong>{money(p.price)}</strong><p>{p.color} · {p.description}</p>{showTry&&<Link className="text-button" to={tryUrl(p.id)} navigate={navigate} onClick={close}>Thử đồ <ChevronRight size={14}/></Link>}</div></div>
    <div className="size-pick">
      <strong>Chọn size</strong>
      <small className={`size-stock-status${soldOut?' is-out':''}`}>{soldOut?'Sản phẩm đã hết hàng':size?`Size ${size}: còn ${selectedQty} sản phẩm`:`Tổng còn ${totalStock} sản phẩm`}</small>
    </div>
    <div className="size-options">{Object.keys(sizeGuide).map(s=>{const n=p.stock?.[s]??0;return <button key={s} type="button" className={`size-option${s===size?' current':''}${!n?' is-empty':''}`} disabled={!n} aria-pressed={s===size} onClick={()=>setSize(s)}><b>{s}</b><small>{n>0?`Còn ${n}`:'Hết'}</small></button>;})}</div>
    <details className="size-chart"><summary>Bảng size gợi ý</summary><table><thead><tr><th>Size</th><th>Chiều cao</th><th>Cân nặng</th></tr></thead><tbody>{Object.entries(sizeGuide).map(([s,g])=><tr key={s}><th>{s}</th><td>{p.sizeChart?.[s]?.height||g.height}</td><td>{p.sizeChart?.[s]?.weight||g.weight}</td></tr>)}</tbody></table><small>Gợi ý chọn size theo chiều cao và cân nặng; nếu phân vân giữa 2 size, hãy ưu tiên size lớn hơn.</small></details>
    {error&&<p role="alert" className="error">{error}</p>}
    <button className="btn btn-primary wide" disabled={soldOut||!size||busy} onClick={async()=>{setBusy(true);setError('');try{await add(p,size);close();}catch(e){setError(e.message);}finally{setBusy(false);}}}><ShoppingBag size={17}/> {soldOut?'Hết hàng':'Thêm vào giỏ'}</button>
  </Dialog>;
}
export function AddressBookDialog({addresses=[],defaultName='',close,onSave}) {
  const [editing,setEditing]=useState(null); // null | { id?, fullName, phone, address, label, isDefault }
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const startNew=()=>setEditing({id:'',fullName:defaultName||'',phone:'',address:'',label:'Nhà riêng',isDefault:!addresses.length});
  async function persist(nextList) {
    setBusy(true);setError('');
    try { await onSave(nextList); setEditing(null); }
    catch(ex){ setError(ex.message); }
    finally{ setBusy(false); }
  }
  async function saveForm(e) {
    e.preventDefault();
    const item={
      id: editing.id || `addr_${Date.now()}`,
      fullName: editing.fullName.trim(),
      phone: editing.phone.trim(),
      address: editing.address.trim(),
      label: editing.label || 'Nhà riêng',
      isDefault: Boolean(editing.isDefault || !addresses.length),
    };
    const base=addresses.map(a=>item.isDefault?{...a,isDefault:false}:a);
    const exists=base.some(a=>a.id===item.id);
    const next=exists?base.map(a=>a.id===item.id?item:a):[item,...base];
    await persist(next);
  }
  return <Dialog title={editing?(editing.id?'Cập nhật địa chỉ':'Thêm địa chỉ mới'):'Sổ địa chỉ nhận hàng'} eyebrow="ĐỊA CHỈ GIAO HÀNG" close={close}>
    {editing?<form className="form-stack" onSubmit={saveForm}>
      <label>Họ và tên người nhận<input required minLength={2} maxLength={80} placeholder="Nguyễn Văn A" value={editing.fullName} onChange={e=>setEditing(x=>({...x,fullName:e.target.value}))}/></label>
      <label>Số điện thoại<input required type="tel" minLength={8} maxLength={20} placeholder="0901234567" value={editing.phone} onChange={e=>setEditing(x=>({...x,phone:e.target.value}))}/></label>
      <label>Địa chỉ giao hàng<input required minLength={5} maxLength={240} placeholder="Số nhà, đường, phường/xã, quận/huyện, tỉnh/thành" value={editing.address} onChange={e=>setEditing(x=>({...x,address:e.target.value}))}/></label>
      <div className="tone-field">
        <span>Loại địa chỉ</span>
        <div className="segmented">
          {['Nhà riêng','Văn phòng'].map(lb=><button key={lb} type="button" style={{flex:1}} className={editing.label===lb?'current':''} onClick={()=>setEditing(x=>({...x,label:lb}))}>{lb}</button>)}
        </div>
      </div>
      <label className="check-label"><input type="checkbox" checked={editing.isDefault} onChange={e=>setEditing(x=>({...x,isDefault:e.target.checked}))}/> Đặt làm địa chỉ mặc định</label>
      {error&&<p role="alert" className="error">{error}</p>}
      <div className="addr-form-actions">
        <button type="button" className="btn btn-outline" disabled={busy} onClick={()=>{setEditing(null);setError('');}}>Hủy</button>
        <button className="btn btn-primary" disabled={busy}>{busy?'Đang lưu...':'Lưu địa chỉ'}</button>
      </div>
    </form>:<>
      {!addresses.length?<Empty icon={MapPin} title="Chưa có địa chỉ nào">
        <p>Lưu sẵn số điện thoại và địa chỉ để thanh toán nhanh trong 1 chạm.</p>
        <button className="btn btn-primary" onClick={startNew}><Plus size={16}/> Thêm địa chỉ mới</button>
      </Empty>:<div className="form-stack">
        <div className="addr-list">
          {addresses.map(a=><article className={`addr-card${a.isDefault?' is-default':''}`} key={a.id}>
            <div className="addr-card-head">
              <strong>{a.fullName}</strong>
              <span className="addr-phone">{a.phone}</span>
              <span className="addr-tag">{a.label}</span>
              {a.isDefault&&<span className="addr-tag is-primary">Mặc định</span>}
            </div>
            <p className="addr-text">{a.address}</p>
            <div className="addr-card-actions">
              <button type="button" className="text-button" disabled={busy} onClick={()=>setEditing({...a})}><Pencil size={13}/> Sửa</button>
              {!a.isDefault&&<button type="button" className="text-button" disabled={busy} onClick={()=>persist(addresses.map(x=>({...x,isDefault:x.id===a.id})))}>Đặt mặc định</button>}
              <button type="button" className="text-button addr-del" disabled={busy} onClick={()=>persist(addresses.filter(x=>x.id!==a.id))}>Xóa</button>
            </div>
          </article>)}
        </div>
        {error&&<p role="alert" className="error">{error}</p>}
        <button type="button" className="btn btn-outline wide" disabled={busy||addresses.length>=10} onClick={startNew}><Plus size={16}/> Thêm địa chỉ mới</button>
      </div>}
    </>}
  </Dialog>;
}
export function Cart({cart,session,close,update,onOrderCreated,onCatalogChange,onSaveAddresses,notify,tryOnJobId,navigate}) {
  const savedAddresses=session?.addresses||[];
  const defaultAddr=savedAddresses.find(a=>a.isDefault)||savedAddresses[0]||null;
  const [busy,setBusy]=useState(''),[error,setError]=useState('');
  const submitting=useRef(false);
  const [step,setStep]=useState('cart'); // 'cart' | 'checkout' | 'done'
  const [order,setOrder]=useState(null);
  const [selectedAddrId,setSelectedAddrId]=useState(defaultAddr?.id||'');
  const [showPicker,setShowPicker]=useState(false);
  const [editingAddr,setEditingAddr]=useState(!defaultAddr);
  const [saveForLater,setSaveForLater]=useState(true);
  const [shipping,setShipping]=useState({
    fullName: defaultAddr?.fullName || session?.user?.name || '',
    phone: defaultAddr?.phone || '',
    address: defaultAddr?.address || '',
    label: defaultAddr?.label || 'Nhà riêng',
    note: '',
    paymentMethod: 'cod',
  });
  const pickAddress=a=>{
    setSelectedAddrId(a.id);
    setShipping(s=>({...s,fullName:a.fullName,phone:a.phone,address:a.address,label:a.label||'Nhà riêng'}));
    setEditingAddr(false);
    setShowPicker(false);
  };
  const categories = new Set(cart.items.map(i => i.product?.category).filter(Boolean));
  const comboPercent = Math.round(COMBO_DISCOUNT_RATE * 100);
  const discount = categories.size >= 2 ? Math.round(cart.total * COMBO_DISCOUNT_RATE) : 0;
  const finalTotal = Math.max(0, cart.total - discount);

  const apply=async(item,quantity)=>{
    setBusy(item.productId+item.size);setError('');
    try{await update(item,quantity);}catch(e){setError(e.message);}finally{setBusy('');}
  };

  async function saveCurrentAddress() {
    if (!onSaveAddresses) return;
    const fullName=shipping.fullName.trim(), phone=shipping.phone.trim(), address=shipping.address.trim();
    if (fullName.length<2 || phone.length<8 || address.length<5) return;
    const item={
      id: selectedAddrId || `addr_${Date.now()}`,
      fullName, phone, address,
      label: shipping.label || 'Nhà riêng',
      isDefault: true,
    };
    const base=savedAddresses.map(a=>({...a,isDefault:false}));
    const exists=base.some(a=>a.id===item.id);
    const next=exists?base.map(a=>a.id===item.id?item:a):[item,...base];
    await onSaveAddresses(next, false);
    setSelectedAddrId(item.id);
    setEditingAddr(false);
  }

  async function submitCheckout(e) {
    e.preventDefault();
    if (submitting.current) return;
    submitting.current=true;
    setBusy('checkout');
    setError('');
    try {
      if (!/^(\+84|0)[0-9]{8,10}$/.test(shipping.phone.trim())) {
        throw new Error('Số điện thoại không hợp lệ (VD: 0901234567 hoặc +84901234567).');
      }
      if (saveForLater && editingAddr && onSaveAddresses) {
        try { await saveCurrentAddress(); } catch {}
      }
      const res = await api('/orders', 'POST', {
        shippingInfo: {
          fullName: shipping.fullName,
          phone: shipping.phone,
          address: shipping.address,
          note: shipping.note,
        },
        paymentMethod: shipping.paymentMethod,
        ...(tryOnJobId ? { tryOnJobId } : {}),
      });
      setOrder(res.order);
      onOrderCreated?.(res.cart);
      setStep('done');
      notify?.(`Đặt hàng thành công · Mã đơn ${res.order.orderId.slice(0, 8).toUpperCase()}`);
    } catch (ex) {
      setError(ex.message);
    } finally {
      submitting.current=false;
      setBusy('');
    }
  }

  return <Dialog title={step==='done'?(order?.status==='pending_payment'?'Chờ thanh toán đơn hàng':order?.status==='cancelled'?'Đã hủy đơn hàng':'Đặt hàng thành công'):step==='checkout'?'Thanh toán (Checkout)':`Giỏ hàng (${cart.count})`} eyebrow="TÚI ĐỒ & THANH TOÁN" close={close} drawer>
    {step==='done'&&order ? <div className="form-stack">
      <div style={{
        background: order.status==='cancelled' ? '#fdf2f2' : order.status==='pending_payment' ? '#fffbeb' : '#f0f7f2',
        border: order.status==='cancelled' ? '1px solid #f5c2c7' : order.status==='pending_payment' ? '1px solid #fde68a' : '1px solid #c5e1cd',
        borderRadius: '8px',
        padding: '12px',
      }}>
        <strong style={{display:'flex',alignItems:'center',gap:'6px',color:order.status==='cancelled'?'#9b1c1c':order.status==='pending_payment'?'#92400e':'#1e5631'}}>
          {order.status==='cancelled' ? 'Đơn hàng đã được hủy' : order.status==='pending_payment' ? 'Đơn hàng đang chờ thanh toán' : <><Check size={17}/> Đơn hàng đã được xác nhận</>}
        </strong>
        <p className="muted" style={{margin:'6px 0 0'}}>Mã đơn: <strong>{order.orderId.slice(0, 8).toUpperCase()}</strong></p>
        <p className="muted" style={{margin:'4px 0 0'}}>Trạng thái đơn: <strong>{ORDER_STATUS_TEXT[order.status] || order.status}</strong></p>
        <p className="muted" style={{margin:'4px 0 0'}}>Thanh toán: <strong>{PAYMENT_STATUS_TEXT[order.paymentStatus || 'unpaid'] || order.paymentStatus}</strong></p>
        <p className="muted" style={{margin:'4px 0 0'}}>Thời điểm chốt đơn: <strong>{formatOrderTime(order.createdAt)}</strong></p>
        <p className="muted" style={{margin:'4px 0 0'}}>Ngày giao dự kiến: <strong>{formatDeliveryDate(order.estimatedDelivery)}</strong></p>
        <p className="muted" style={{margin:'4px 0 0'}}>Người nhận: {order.shippingInfo.fullName} · {order.shippingInfo.phone}</p>
        <p className="muted" style={{margin:'4px 0 0'}}>Địa chỉ: {order.shippingInfo.address}</p>
      </div>
      <div className="cart-total"><span>Tổng thanh toán</span><strong>{money(order.total)}</strong></div>
      {order.status!=='cancelled'&&['bank_transfer','momo','card'].includes(order.paymentMethod)&&<div style={{background:'#fff',border:'1px solid #e5e7eb',borderRadius:'8px',padding:'12px',textAlign:'center'}}>
        {order.paymentMethod==='card'?<>
          <strong style={{display:'block',marginBottom:'6px'}}>Thanh toán thẻ ngân hàng</strong>
          <p className="muted" style={{margin:'0 0 6px',fontSize:'0.82rem'}}>Mã giao dịch: <strong>FORME {order.orderId.slice(0, 8).toUpperCase()}</strong></p>
        </>:<>
          <strong style={{display:'block',marginBottom:'6px'}}>{order.paymentMethod==='momo'?'Quét mã QR thanh toán MoMo / VietQR':'Quét mã QR chuyển khoản ngân hàng'}</strong>
          <img src={buildPaymentQrUrl(order)} alt="Mã QR thanh toán đơn hàng" style={{width:'210px',maxWidth:'100%',borderRadius:'6px',border:'1px solid #f3f4f6'}}/>
          <p className="muted" style={{margin:'6px 0 0',fontSize:'0.82rem'}}>Nội dung CK: <strong>FORME {order.orderId.slice(0, 8).toUpperCase()}</strong></p>
        </>}
        {order.paymentStatus!=='paid'&&<button type="button" style={{marginTop:'10px',width:'100%',padding:'8px 14px',borderRadius:'4px',fontWeight:600,border:'1px solid #1e5631',background:'#1e5631',color:'#fff',cursor:'pointer'}} disabled={busy==='pay'} onClick={async()=>{
          setBusy('pay');setError('');
          try {
            const res = await api(`/orders/${order.orderId}/confirm-payment`, 'POST', {});
            setOrder(res.order);
            onCatalogChange?.();
            notify?.(`Đã xác nhận thanh toán đơn ${order.orderId.slice(0, 8).toUpperCase()}.`);
          } catch (ex) { setError(ex.message); } finally { setBusy(''); }
        }}>{busy==='pay'?'Đang xác nhận...':order.paymentMethod==='card'?'Xác nhận thanh toán thẻ':'Tôi đã chuyển khoản (Xác nhận)'}</button>}
      </div>}
      {error&&<p role="alert" className="error">{error}</p>}
      {(order.status==='cancelled'||(['confirmed','pending_payment'].includes(order.status)&&order.paymentStatus!=='paid'))&&<button type="button" style={{...cancelBtnStyle(order.status==='cancelled'),width:'100%'}} disabled={order.status==='cancelled'||busy==='cancel'} onClick={async()=>{
        setBusy('cancel');setError('');
        try {
          const res = await api(`/orders/${order.orderId}/cancel`, 'PATCH');
          setOrder(res.order);
          onCatalogChange?.();
          notify?.(`Đã hủy đơn ${order.orderId.slice(0, 8).toUpperCase()} và hoàn tồn kho.`);
        } catch (ex) { setError(ex.message); } finally { setBusy(''); }
      }}>{order.status==='cancelled'?'Đã hủy đơn':busy==='cancel'?'Đang hủy đơn...':'Hủy đơn'}</button>}
      <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:'8px'}}>
        <Link className="btn btn-outline" to="/account" navigate={navigate} onClick={close}>Theo dõi đơn hàng</Link>
        <button className="btn btn-primary" onClick={close}>Tiếp tục mua sắm <ArrowRight size={16}/></button>
      </div>
    </div>
    : !cart.items.length ? <Empty title="Giỏ hàng đang trống"><button className="btn btn-primary" onClick={close}>Tiếp tục khám phá</button></Empty>
    : step==='checkout' ? <form className="form-stack" onSubmit={submitCheckout}>
      <div className="addr-checkout-box">
        <div className="addr-box-head">
          <span><MapPin size={15}/> Địa chỉ nhận hàng</span>
          <div className="addr-box-tools">
            {savedAddresses.length>0&&<button type="button" className="text-button" onClick={()=>setShowPicker(v=>!v)}>{showPicker?'Đóng danh sách':'Thay đổi'}</button>}
            {!editingAddr&&<button type="button" className="text-button" onClick={()=>setEditingAddr(true)}>Sửa</button>}
          </div>
        </div>
        {showPicker&&savedAddresses.length>0&&<div className="addr-picker">
          {savedAddresses.map(a=><button key={a.id} type="button" className={`addr-pick-item${a.id===selectedAddrId?' is-selected':''}`} onClick={()=>pickAddress(a)}>
            <div>
              <strong>{a.fullName} · {a.phone}</strong>
              {a.isDefault&&<span className="addr-tag is-primary">Mặc định</span>}
            </div>
            <small>{a.address}</small>
          </button>)}
          <button type="button" className="btn btn-outline btn-sm wide" onClick={()=>{setSelectedAddrId('');setShipping(s=>({...s,fullName:session?.user?.name||'',phone:'',address:''}));setEditingAddr(true);setShowPicker(false);}}><Plus size={14}/> Thêm địa chỉ mới</button>
        </div>}
        {!editingAddr&&shipping.phone&&shipping.address?<div className="addr-summary">
          <strong>{shipping.fullName} · {shipping.phone}</strong>
          <p>{shipping.address}</p>
        </div>:<div className="form-stack" style={{marginTop:'10px'}}>
          <label>Họ và tên người nhận<input required minLength={2} maxLength={80} placeholder="Nguyễn Văn A" value={shipping.fullName} onChange={e=>setShipping(s=>({...s,fullName:e.target.value}))}/></label>
          <label>Số điện thoại<input required type="tel" minLength={8} maxLength={20} placeholder="0901234567" value={shipping.phone} onChange={e=>setShipping(s=>({...s,phone:e.target.value}))}/></label>
          <label>Địa chỉ giao hàng<input required minLength={5} maxLength={240} placeholder="Số nhà, đường, quận/huyện, tỉnh/thành" value={shipping.address} onChange={e=>setShipping(s=>({...s,address:e.target.value}))}/></label>
          <div className="addr-inline-foot">
            <label className="check-label" style={{margin:0}}><input type="checkbox" checked={saveForLater} onChange={e=>setSaveForLater(e.target.checked)}/> Lưu làm địa chỉ mặc định</label>
            {onSaveAddresses&&<button type="button" className="text-button" disabled={busy==='saveAddr'} onClick={async()=>{setBusy('saveAddr');setError('');try{await saveCurrentAddress();notify?.('Đã lưu địa chỉ mặc định.');}catch(ex){setError(ex.message);}finally{setBusy('');}}}>Lưu ngay</button>}
          </div>
        </div>}
      </div>
      <label>Phương thức thanh toán<select value={shipping.paymentMethod} onChange={e=>setShipping(s=>({...s,paymentMethod:e.target.value}))}>
        <option value="cod">Thanh toán khi nhận hàng (COD)</option>
        <option value="bank_transfer">Chuyển khoản ngân hàng</option>
        <option value="momo">Ví điện tử MoMo</option>
        <option value="card">Thẻ tín dụng / ghi nợ</option>
      </select></label>
      <label>Ghi chú <small>(tùy chọn)</small><input maxLength={240} placeholder="Giao giờ hành chính..." value={shipping.note} onChange={e=>setShipping(s=>({...s,note:e.target.value}))}/></label>
      <div className="cart-total"><span>Tạm tính ({cart.count} món)</span><strong>{money(cart.total)}</strong></div>
      {discount>0?<div className="cart-total" style={{color:'#1e5631'}}><span>Ưu đãi phối set ({comboPercent}%)</span><strong>-{money(discount)}</strong></div>:<p className="combo-hint">Chọn thêm sản phẩm thuộc danh mục khác (Áo, Quần/Váy hoặc Đầm) để tự động giảm {comboPercent}% cho toàn đơn.</p>}
      <div className="cart-total"><span>Tổng cộng</span><strong>{money(finalTotal)}</strong></div>
      {error&&<p role="alert" className="error">{error}</p>}
      <button className="btn btn-primary wide" disabled={busy==='checkout'}>{busy==='checkout'?'Đang tạo đơn hàng...':'Xác nhận đặt hàng'} <ArrowRight size={16}/></button>
      <button type="button" className="text-button center" disabled={busy==='checkout'} onClick={()=>{setStep('cart');setError('');}}>Quay lại giỏ hàng</button>
    </form>
    : <>
      <div className="cart-lines">{cart.items.map(item=><article className="cart-line" key={item.productId+item.size}>
        <img src={item.product.image} alt={item.product.name}/><div><strong>{item.product.name}</strong><small>{item.product.color} · Size {item.size}</small><div className="stepper">
          <IconButton label="Giảm số lượng" disabled={!!busy||item.quantity===1} onClick={()=>apply(item,item.quantity-1)}><Minus size={14}/></IconButton><span>{item.quantity}</span><IconButton label="Tăng số lượng" disabled={!!busy||item.quantity>=item.product.stock[item.size]} onClick={()=>apply(item,item.quantity+1)}><Plus size={14}/></IconButton>
        </div></div><div className="cart-line-end"><IconButton label="Xóa sản phẩm" disabled={!!busy} onClick={()=>apply(item,0)}><Trash2 size={16}/></IconButton><strong>{money(item.subtotal)}</strong></div>
      </article>)}</div>
      {error&&<p role="alert" className="error">{error}</p>}
      <div className="cart-total"><span>Tạm tính</span><strong>{money(cart.total)}</strong></div>
      {discount>0?<div className="cart-total" style={{color:'#1e5631'}}><span>Ưu đãi phối set ({comboPercent}%)</span><strong>-{money(discount)}</strong></div>:<p className="combo-hint">Chọn thêm sản phẩm thuộc danh mục khác (Áo, Quần/Váy hoặc Đầm) để tự động giảm {comboPercent}%.</p>}
      <div className="cart-total"><span>Tổng thanh toán</span><strong>{money(finalTotal)}</strong></div>
      <button className="btn btn-outline wide" disabled={!!busy} onClick={()=>{close();navigate('/checkout');}}>Đi tới Tính tiền <ArrowRight size={16}/></button>
      <button className="btn btn-primary wide" onClick={()=>{setStep('checkout');setError('');}}>Tiến hành thanh toán <ArrowRight size={16}/></button>
      <button type="button" className="text-button center" onClick={close}>Tiếp tục khám phá</button>
    </>}
  </Dialog>;
}
function ChangePasswordDialog({close,notify}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[show,setShow]=useState(false);
  async function handleSubmit(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const currentPassword = String(form.get('currentPassword') || '');
    const newPassword = String(form.get('newPassword') || '');
    const confirmPassword = String(form.get('confirmPassword') || '');
    if (newPassword !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }
    setBusy(true); setError('');
    try {
      const res = await api('/auth/change-password', 'POST', {currentPassword, newPassword});
      notify(res.message || 'Đổi mật khẩu thành công.');
      close();
    } catch (ex) {
      setError(ex.message);
    } finally {
      setBusy(false);
    }
  }
  return <Dialog title="Đổi mật khẩu" eyebrow="BẢO MẬT TÀI KHOẢN" close={close}>
    <form className="form-stack" onSubmit={handleSubmit}>
      <label>Mật khẩu hiện tại<span className="password-wrap"><input name="currentPassword" type={show?'text':'password'} autoComplete="current-password" minLength={8} maxLength={128} required placeholder="Nhập mật khẩu hiện tại"/><IconButton label={show?'Ẩn mật khẩu':'Hiện mật khẩu'} onClick={()=>setShow(v=>!v)}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</IconButton></span></label>
      <label>Mật khẩu mới<input name="newPassword" type={show?'text':'password'} autoComplete="new-password" minLength={8} maxLength={128} required placeholder="Tối thiểu 8 ký tự (hoa, thường, số, ký tự đặc biệt)"/></label>
      <label>Nhập lại mật khẩu mới<input name="confirmPassword" type={show?'text':'password'} autoComplete="new-password" minLength={8} maxLength={128} required placeholder="Xác nhận mật khẩu mới"/></label>
      {error&&<p role="alert" className="error">{error}</p>}
      <button className="btn btn-primary wide" disabled={busy}>{busy?'Đang cập nhật...':'Cập nhật mật khẩu'} <ArrowRight size={17}/></button>
    </form>
  </Dialog>;
}
function AddProductDialog({product=null,close,onCreated,notify}) {
  const isEdit = Boolean(product);
  const CUTS_BY_CAT = {
    tops: [['shirt','Áo sơ mi'],['tee','Áo thun / Polo'],['tank','Áo sát nách / Hai dây'],['wrap','Áo vạt chéo'],['blazer','Áo khoác / Blazer']],
    bottoms: [['pants','Quần dài / Quần tây'],['skirt','Chân váy']],
    dresses: [['dress','Đầm liền']],
  };
  const [form,setForm]=useState({
    id: product?.id || '',
    name: product?.name || '',
    price: String(product?.price ?? 499000),
    category: product?.category || 'tops',
    cut: product?.cut || CUTS_BY_CAT[product?.category || 'tops']?.[0]?.[0] || 'shirt',
    gender: product?.gender || 'unisex',
    color: product?.color || '',
    defaultStock: '5',
    badge: product?.badge ?? 'Mới',
    description: product?.description || '',
    occasions: Array.isArray(product?.occasions) && product.occasions.length ? product.occasions : ['casual'],
    image: product?.image || '',
    garmentImage: '',
  });
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const setField=(k,v)=>setForm(s=>({...s,[k]:v}));
  const changeCategory=cat=>{
    const nextCut=CUTS_BY_CAT[cat]?.[0]?.[0]||'';
    setForm(s=>({...s,category:cat,cut:nextCut,gender:cat==='dresses'?'female':s.gender}));
  };
  const toggleOccasion=occ=>setForm(s=>({
    ...s,
    occasions:s.occasions.includes(occ)?s.occasions.filter(x=>x!==occ):[...s.occasions,occ],
  }));
  const readFileAsDataUrl=(file,field)=>{
    if(!file)return;
    if(file.size>8*1024*1024){setError('Ảnh tối đa 8 MB.');return;}
    const reader=new FileReader();
    reader.onload=()=>setField(field,String(reader.result||''));
    reader.onerror=()=>setError('Không đọc được tệp ảnh.');
    reader.readAsDataURL(file);
  };
  async function handleSubmit(e) {
    e.preventDefault();
    if(busy)return;
    setError('');
    if(!form.image){setError('Vui lòng chọn ảnh sản phẩm.');return;}
    setBusy(true);
    try {
      const payload = {
        name:form.name.trim(),
        price:Number(form.price),
        category:form.category,
        cut:form.cut,
        gender:form.gender,
        color:form.color.trim(),
        badge:form.badge.trim(),
        description:form.description.trim(),
        occasions:form.occasions.length?form.occasions:['casual'],
        ...(isEdit && form.id.trim() && form.id.trim() !== product.id ? { newId: form.id.trim().toLowerCase() } : {}),
        ...(isEdit ? {} : { defaultStock:Number(form.defaultStock) }),
        ...(form.image && (!isEdit || form.image !== product.image) ? { image:form.image } : {}),
        ...(form.garmentImage ? { garmentImage:form.garmentImage } : {}),
      };
      const res = isEdit
        ? await api(`/admin/products/${encodeURIComponent(product.id)}`, 'PATCH', payload)
        : await api('/admin/products', 'POST', { ...payload, image: form.image, badge: payload.badge || 'Mới' });
      notify?.(isEdit ? `Đã cập nhật sản phẩm "${res.product.name}".` : `Đã thêm sản phẩm "${res.product.name}".`);
      onCreated?.(res.product);
      close();
    } catch (ex) {
      setError(ex.message || (isEdit ? 'Không thể cập nhật sản phẩm.' : 'Không thể thêm sản phẩm.'));
    } finally {
      setBusy(false);
    }
  }
  return <Dialog title={isEdit ? 'Sửa sản phẩm' : 'Thêm sản phẩm mới'} eyebrow="QUẢN TRỊ DANH MỤC" close={close}>
    <form className="form-stack" onSubmit={handleSubmit}>
      {isEdit&&<label>Mã sản phẩm (ID)<input required pattern="[a-z0-9-]{2,48}" value={form.id} onChange={e=>setField('id',e.target.value.toLowerCase().replace(/[^a-z0-9-]/g,''))} placeholder="vd: terracotta-tee"/><small className="muted">Chỉ gồm chữ thường không dấu, số và dấu gạch ngang (-).</small></label>}
      <label>Tên sản phẩm<input required minLength={2} maxLength={80} value={form.name} onChange={e=>setField('name',e.target.value)} placeholder="VD: Áo sơ mi Linen Trắng"/></label>
      <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:'10px'}}>
        <label>Giá bán (VNĐ)<input type="number" required min={10000} max={50000000} step={1000} value={form.price} onChange={e=>setField('price',e.target.value)}/></label>
        <label>Màu sắc<input required maxLength={40} value={form.color} onChange={e=>setField('color',e.target.value)} placeholder="VD: Trắng ngà, Đen..."/></label>
      </div>
      <div style={{display:'grid',gridTemplateColumns:'1fr 1fr 1fr',gap:'10px'}}>
        <label>Danh mục<select value={form.category} onChange={e=>changeCategory(e.target.value)}>
          <option value="tops">Áo</option><option value="bottoms">Quần &amp; váy</option><option value="dresses">Đầm liền</option>
        </select></label>
        <label>Kiểu dáng<select value={form.cut} onChange={e=>setField('cut',e.target.value)}>
          {(CUTS_BY_CAT[form.category]||[]).map(([v,l])=><option key={v} value={v}>{l}</option>)}
        </select></label>
        <label>Giới tính<select value={form.gender} onChange={e=>setField('gender',e.target.value)}>
          <option value="female">Nữ</option><option value="male">Nam</option><option value="unisex">Unisex</option>
        </select></label>
      </div>
      <div style={{display:'grid',gridTemplateColumns:isEdit?'1fr':'1fr 1fr',gap:'10px'}}>
        {!isEdit&&<label>Tồn kho mỗi size (XS–3XL)<input type="number" min={0} max={10000} step={1} value={form.defaultStock} onChange={e=>setField('defaultStock',e.target.value)}/></label>}
        <label>Nhãn nổi bật<input maxLength={24} value={form.badge} onChange={e=>setField('badge',e.target.value)} placeholder="Mới / Bán chạy..."/></label>
      </div>
      <div>
        <small style={{display:'block',marginBottom:'6px',fontWeight:600}}>Dịp mặc phù hợp</small>
        <div style={{display:'flex',gap:'14px',flexWrap:'wrap'}}>
          {[['office','Đi làm'],['casual','Dạo phố / Đi chơi'],['formal','Dự tiệc']].map(([k,label])=><label key={k} style={{display:'inline-flex',alignItems:'center',gap:'6px',cursor:'pointer',fontWeight:400}}>
            <input type="checkbox" checked={form.occasions.includes(k)} onChange={()=>toggleOccasion(k)}/> {label}
          </label>)}
        </div>
      </div>
      <label>Ảnh sản phẩm (chọn tệp để tự tải lên Supabase Storage · JPG/PNG/WebP)<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>readFileAsDataUrl(e.target.files?.[0],'image')}/></label>
      <label>Hoặc dán link ảnh Supabase có sẵn<input type="url" value={form.image.startsWith('data:')?'':form.image} onChange={e=>setField('image',e.target.value)} placeholder="https://...supabase.co/storage/v1/object/public/product-images/..."/></label>
      {form.image&&<div style={{display:'flex',alignItems:'center',gap:'12px'}}>
        <img src={form.image} alt="Xem trước sản phẩm" style={{width:'72px',height:'96px',objectFit:'cover',borderRadius:'6px',border:'1px solid var(--line)'}}/>
        <small className="muted">Ảnh này sẽ tự lưu lên Supabase Storage (bucket product-images) và dùng cho cả Cửa hàng lẫn AI thử đồ.</small>
      </div>}
      <label>Ảnh trang phục riêng cho thử đồ AI (tùy chọn)<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>readFileAsDataUrl(e.target.files?.[0],'garmentImage')}/></label>
      <label>Mô tả ngắn<textarea rows={2} maxLength={300} value={form.description} onChange={e=>setField('description',e.target.value)} placeholder="Chất liệu, phom dáng, gợi ý phối đồ..."/></label>
      {error&&<p role="alert" className="error">{error}</p>}
      <button className="btn btn-primary wide" disabled={busy}>{busy?'Đang lưu sản phẩm...':(isEdit?'Lưu thay đổi':'Thêm vào cửa hàng')} {isEdit?<Check size={16}/>:<Plus size={16}/>}</button>
    </form>
  </Dialog>;
}
function CreateAccountDialog({close,onCreated,notify}) {
  const [form,setForm]=useState({name:'',email:'',password:'',role:'store_staff'});
  const [show,setShow]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const setField=(k,v)=>setForm(s=>({...s,[k]:v}));
  async function handleSubmit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      const res = await api('/admin/accounts', 'POST', {
        name: form.name.trim(),
        email: form.email.trim().toLowerCase(),
        password: form.password,
        role: form.role,
      });
      notify?.(`Đã tạo tài khoản ${ROLE_LABELS[res.account.role] || res.account.role}: ${res.account.email}`);
      onCreated?.(res.account);
      close();
    } catch (ex) {
      setError(ex.message || 'Không thể tạo tài khoản quản trị.');
    } finally {
      setBusy(false);
    }
  }
  return <Dialog title="Tạo tài khoản quản trị & nhân viên" eyebrow="QUẢN LÝ TÀI KHOẢN NỘI BỘ" close={close}>
    <form className="form-stack" onSubmit={handleSubmit}>
      <label>Họ và tên<input required minLength={2} maxLength={60} value={form.name} onChange={e=>setField('name',e.target.value)} placeholder="VD: Nguyễn Minh Anh"/></label>
      <label>Địa chỉ email<input required type="email" maxLength={200} value={form.email} onChange={e=>setField('email',e.target.value)} placeholder="staff@forme.demo"/></label>
      <label>Mật khẩu<span className="password-wrap"><input required type={show?'text':'password'} minLength={8} maxLength={128} value={form.password} onChange={e=>setField('password',e.target.value)} placeholder="Tối thiểu 8 ký tự"/><IconButton label={show?'Ẩn mật khẩu':'Hiện mật khẩu'} onClick={()=>setShow(v=>!v)}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</IconButton></span></label>
      <label>Vai trò quản trị<select value={form.role} onChange={e=>setField('role',e.target.value)}>
        {INTERNAL_ROLES.map(r=><option key={r} value={r}>{ROLE_LABELS[r]} ({r})</option>)}
      </select></label>
      <small className="muted">
        {form.role==='tech_admin'?'Toàn quyền hệ thống, cấu hình kỹ thuật và tạo tài khoản nội bộ.':
         form.role==='store_owner'?'Chỉ xem sổ sách, tổng quan doanh thu, đơn hàng và tồn kho (chỉ đọc).':
         'Vận hành hàng ngày: thêm/sửa sản phẩm, chỉnh tồn kho và xử lý đơn hàng.'}
      </small>
      {error&&<p role="alert" className="error">{error}</p>}
      <button className="btn btn-primary wide" disabled={busy}>{busy?'Đang tạo tài khoản...':'Tạo tài khoản nội bộ'} <UserPlus size={16}/></button>
    </form>
  </Dialog>;
}
export function Account({session,products,navigate,onSession,onContinueGuest,editProfile,notify,onCatalogChange,onSaveAddresses}) {
  const [mode,setMode]=useState('login'),[visible,setVisible]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [pendingEmail,setPendingEmail]=useState(''),[pwDialog,setPwDialog]=useState(false),[addrDialog,setAddrDialog]=useState(false),[addProdDialog,setAddProdDialog]=useState(false),[editingProd,setEditingProd]=useState(null),[createAccDialog,setCreateAccDialog]=useState(false);
  const [history,setHistory]=useState(null),[orders,setOrders]=useState(null),[adminOrders,setAdminOrders]=useState(null),[overview,setOverview]=useState(null),[adminAccounts,setAdminAccounts]=useState(null);
  const [cancellingId,setCancellingId]=useState(''),[payingOrderId,setPayingOrderId]=useState(''),[confirmingPayId,setConfirmingPayId]=useState(''),[updatingStatusId,setUpdatingStatusId]=useState('');
  const [invSearch,setInvSearch]=useState(''),[invDrafts,setInvDrafts]=useState({}),[savingInvKey,setSavingInvKey]=useState('');
  const [adminOrderPage,setAdminOrderPage]=useState(1);
  const ADMIN_ORDERS_PER_PAGE = 5;
  const cognitoOn = Boolean(session?.settings?.cognitoEnabled);
  const userRole = normalizeRole(session?.user?.role);
  const hasAnyAdmin = isAnyAdmin(userRole);
  const hasTechAdmin = isTechAdmin(userRole);
  const hasStoreOwner = isStoreOwner(userRole);
  const hasStoreManage = canManageStore(userRole);
  const hasAccountManage = canManageAccounts(userRole);
  useEffect(()=>{
    let active=true;
    setHistory(null);setOrders(null);setAdminOrders(null);setOverview(null);setAdminAccounts(null);setAdminOrderPage(1);
    if(session?.user){
      api('/try-ons').then(r=>{if(active)setHistory(r.items);}).catch(e=>{if(active)setError(e.message);});
      api('/orders').then(r=>{if(active)setOrders(r.items.filter(o=>o.status!=='cancelled'));}).catch(e=>{if(active)setError(e.message);});
      if(hasAnyAdmin){
        api('/admin/orders').then(r=>{if(active)setAdminOrders(hasStoreOwner ? r.items : r.items.filter(o=>o.status!=='cancelled'));}).catch(()=>{});
        api('/admin/overview').then(r=>{if(active)setOverview(r);}).catch(e=>{if(active)setError(e.message);});
      }
      if(hasAccountManage){
        api('/admin/accounts').then(r=>{if(active)setAdminAccounts(r.accounts);}).catch(()=>{});
      }
    }
    return()=>{active=false;};
  },[session?.user?.id,userRole]);
  async function cancelOrder(orderId) {
    setCancellingId(orderId);setError('');
    try {
      await api(`/orders/${orderId}/cancel`, 'PATCH');
      setOrders(list => list.filter(o => o.orderId !== orderId));
      setAdminOrders(list => list ? list.filter(o => o.orderId !== orderId) : list);
      if (payingOrderId === orderId) setPayingOrderId('');
      onCatalogChange?.();
      notify?.(`Đã hủy đơn #${orderId.slice(0, 8).toUpperCase()} và hoàn tồn kho.`);
    } catch (e) { setError(e.message); } finally { setCancellingId(''); }
  }
  async function confirmOrderPayment(orderId) {
    setConfirmingPayId(orderId);setError('');
    try {
      const res = await api(`/orders/${orderId}/confirm-payment`, 'POST', {});
      setOrders(list => list ? list.map(o => o.orderId === orderId ? res.order : o) : list);
      setAdminOrders(list => list ? list.map(o => o.orderId === orderId ? res.order : o) : list);
      setPayingOrderId('');
      notify?.(`Đã xác nhận thanh toán đơn #${orderId.slice(0, 8).toUpperCase()}.`);
    } catch (e) { setError(e.message); } finally { setConfirmingPayId(''); }
  }
  async function updateOrderStatus(orderId, nextStatus) {
    setUpdatingStatusId(orderId);setError('');
    try {
      const res = await api(`/orders/${orderId}/status`, 'PATCH', { status: nextStatus });
      setOrders(list => list ? list.map(o => o.orderId === orderId ? res.order : o) : list);
      setAdminOrders(list => list ? list.map(o => o.orderId === orderId ? res.order : o) : list);
      const msg = nextStatus === 'shipped' ? 'Đã chuyển sang Đang giao hàng.' : nextStatus === 'delivered' ? 'Đã hoàn tất giao hàng & thanh toán.' : 'Đã cập nhật trạng thái đơn.';
      notify?.(`Đơn #${orderId.slice(0, 8).toUpperCase()}: ${msg}`);
    } catch (e) { setError(e.message); } finally { setUpdatingStatusId(''); }
  }
  async function updateInventory(productId, size, payload, label) {
    const key = `${productId}:${size}`;
    setSavingInvKey(key);setError('');
    try {
      const res = await api('/admin/inventory', 'PATCH', { productId, size, ...payload });
      setInvDrafts(prev => { const next = { ...prev }; delete next[key]; return next; });
      onCatalogChange?.();
      if (hasAnyAdmin) {
        api('/admin/overview').then(r => setOverview(r)).catch(() => {});
      }
      notify?.(`Đã cập nhật tồn kho ${label} (size ${size}): ${res.previous} → ${res.quantity}.`);
    } catch (e) { setError(e.message); } finally { setSavingInvKey(''); }
  }
  const productList = Object.values(products || {});
  const invQuery = invSearch.trim().toLowerCase();
  const filteredInventory = invQuery
    ? productList.filter(p => p.name.toLowerCase().includes(invQuery) || p.id.toLowerCase().includes(invQuery))
    : productList;
  function switchMode(next,emailValue='') {setMode(next);setError('');setNotice('');if(emailValue)setPendingEmail(emailValue);}
  async function submit(data,type) {
    setBusy(true);setError('');setNotice('');
    try{
      const res = await api('/auth/'+type,'POST',data);
      if (type === 'register' && res?.verificationRequired) {
        setPendingEmail(res.email || data.email || '');
        setMode('verify');
        setNotice(res.message || 'Đã gửi mã xác thực tới email của bạn.');
        notify('Vui lòng nhập mã OTP gửi tới email.');
        return;
      }
      onSession(res);
      if (!res.profileSetupPending) notify(type==='logout'?'Bạn đã đăng xuất.':type==='register'?'Đã tạo tài khoản.':'Đã đăng nhập.');
    }catch(e){
      if (e.code === 'EMAIL_NOT_VERIFIED' && data?.email) {
        setPendingEmail(String(data.email).trim().toLowerCase());
        setMode('verify');
      }
      setError(e.message);
    }finally{setBusy(false);}
  }
  async function submitVerify(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get('email') || pendingEmail).trim().toLowerCase();
    const code = String(form.get('code') || '').trim();
    setBusy(true);setError('');setNotice('');
    try {
      const res = await api('/auth/confirm-email', 'POST', {email, code});
      setPendingEmail(email);
      setMode('login');
      setNotice(res.message || 'Xác thực email thành công. Bạn có thể đăng nhập ngay.');
      notify('Xác thực email thành công.');
    } catch (ex) {
      setError(ex.message);
    } finally {setBusy(false);}
  }
  async function resendCode() {
    if (!pendingEmail) {setError('Nhập email trước khi gửi lại mã.');return;}
    setBusy(true);setError('');setNotice('');
    try {
      const res = await api('/auth/resend-code', 'POST', {email: pendingEmail});
      setNotice(res.message || 'Đã gửi lại mã xác thực.');
      notify('Đã gửi lại mã OTP.');
    } catch (ex) {
      setError(ex.message);
    } finally {setBusy(false);}
  }
  async function submitForgot(e) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get('email') || '').trim().toLowerCase();
    setBusy(true);setError('');setNotice('');
    try {
      const res = await api('/auth/forgot-password', 'POST', {email});
      setPendingEmail(email);
      setMode('reset');
      setNotice(res.message || 'Đã gửi mã đặt lại mật khẩu tới email.');
      notify('Vui lòng kiểm tra email để lấy mã OTP.');
    } catch (ex) {
      setError(ex.message);
    } finally {setBusy(false);}
  }
  async function submitReset(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get('email') || pendingEmail).trim().toLowerCase();
    const code = String(form.get('code') || '').trim();
    const newPassword = String(form.get('newPassword') || '');
    setBusy(true);setError('');setNotice('');
    try {
      const res = await api('/auth/reset-password', 'POST', {email, code, newPassword});
      setPendingEmail(email);
      setMode('login');
      setNotice(res.message || 'Đặt lại mật khẩu thành công. Bạn có thể đăng nhập.');
      notify('Đặt lại mật khẩu thành công.');
    } catch (ex) {
      setError(ex.message);
    } finally {setBusy(false);}
  }
  if (!session) return <main className="shell page-loading" aria-busy="true">Đang tải tài khoản…</main>;
  if (session.user) return <main className="shell account-page">
    <div className="page-head"><span className="eyebrow"><span/> FORME° ACCOUNT · {ROLE_LABELS[userRole] || 'Thành viên'}</span><h1>Chào {session.user.name}.</h1><p>{session.user.email}</p></div>
    <div className="account-layout">
      <div className="account-tools">
        <button className="account-row" onClick={editProfile}><Ruler size={19}/><span>Hồ sơ vóc dáng</span><ChevronRight size={17}/></button>
        <button className="account-row" onClick={()=>setAddrDialog(true)}><MapPin size={19}/><span>Địa chỉ nhận hàng ({(session.addresses||[]).length})</span><ChevronRight size={17}/></button>
        <button className="account-row" onClick={()=>setPwDialog(true)}><KeyRound size={19}/><span>Đổi mật khẩu</span><ChevronRight size={17}/></button>
        {hasAccountManage&&<button className="account-row" onClick={()=>setCreateAccDialog(true)}><UserPlus size={19}/><span>Tạo tài khoản quản trị / nhân viên</span><ChevronRight size={17}/></button>}
        <button className="account-row" disabled={busy} onClick={()=>submit(undefined,'logout')}><LogOut size={19}/><span>Đăng xuất</span><ChevronRight size={17}/></button>
        {overview&&<section className="admin-overview">
          <h2><Shield size={18}/> {hasStoreOwner?'Sổ sách & Báo cáo (Chỉ đọc)':hasTechAdmin?'Quản trị kỹ thuật':'Tổng quan cửa hàng'}</h2>
          <dl>
            <div><dt>Sản phẩm</dt><dd>{overview.products}</dd></div>
            <div><dt>Tổng tồn kho</dt><dd>{overview.inventoryUnits ?? '—'}</dd></div>
            <div><dt>Tổng đơn hàng</dt><dd>{overview.orders ?? '—'}</dd></div>
            <div><dt>Doanh thu dự kiến</dt><dd>{money(overview.revenue || 0)}</dd></div>
            <div><dt>Đã thanh toán</dt><dd>{money(overview.paidRevenue || 0)}</dd></div>
            <div><dt>Chưa thanh toán</dt><dd>{money(overview.unpaidRevenue || 0)}</dd></div>
            <div><dt>Đã giao / Hủy</dt><dd>{overview.deliveredOrders ?? 0} / {overview.cancelledOrders ?? 0}</dd></div>
            <div><dt>Tài khoản</dt><dd>{overview.accounts}</dd></div>
            <div><dt>Lượt xử lý còn lưu</dt><dd>{overview.jobs}</dd></div>
          </dl>
          {hasTechAdmin&&overview.settings&&<div style={{marginTop:'12px',paddingTop:'10px',borderTop:'1px solid var(--line)',display:'flex',flexDirection:'column',gap:'6px',fontSize:'0.82rem'}}>
            <strong>Cấu hình kỹ thuật</strong>
            <span className="muted">Try-On Engine: <b>{overview.settings.aiEngine || overview.settings.provider || 'catvton'}</b></span>
            <span className="muted">Xác thực: <b>{cognitoOn?'AWS Cognito':'Local DB'}</b></span>
            <div style={{display:'flex',gap:'10px',flexWrap:'wrap',marginTop:'4px'}}>
              <a href="/api/docs" target="_blank" rel="noreferrer" className="text-button" style={{display:'inline-flex',alignItems:'center',gap:'4px'}}>Swagger UI <ExternalLink size={12}/></a>
              <a href="/api/health" target="_blank" rel="noreferrer" className="text-button" style={{display:'inline-flex',alignItems:'center',gap:'4px'}}>Health <ExternalLink size={12}/></a>
            </div>
          </div>}
        </section>}
      </div><section className="account-history"><h2>Lượt thử đã lưu</h2>{history===null?<p className="muted">Đang tải…</p>:!history.length?<Empty icon={Bookmark} title="Chưa lưu lượt thử nào"><Link className="btn btn-outline" to={tryUrl()} navigate={navigate}>Vào phòng thử đồ</Link></Empty>:<div className="history-grid">{history.map(j=>{const ids=(j.productIds?.length?j.productIds:[j.productId]).filter(Boolean);const title=ids.map(id=>products[id]?.name||id).join(' + ')||'Lượt thử';const link=ids.length>1?`/fitting-room?items=${encodeURIComponent(ids.join(','))}&look=${encodeURIComponent(j.jobId)}`:`${tryUrl(j.productId)}${j.productId?'&':'?'}look=${encodeURIComponent(j.jobId)}`;return <Link key={j.jobId} to={link} navigate={navigate} className="history-item"><img src={j.imageUrl} alt="Ảnh thử trang phục đã lưu"/><strong>{title}</strong><small>{j.mode==='ai'?'AI':'Minh họa 2D'}</small></Link>;})}</div>}
        <h2 style={{marginTop:'28px'}}>Đơn hàng gần đây</h2>
        {orders===null?<p className="muted">Đang tải…</p>:!orders.length?<p className="muted">Chưa có đơn hàng nào.</p>:<div className="order-cards">{orders.map(o=><article className="order-card" key={o.orderId}>
          <div className="order-card-top">
            <div>
              <div className="order-title-row">
                <strong>Đơn #{o.orderId.slice(0,8).toUpperCase()}</strong>
                <span className={`pay-pill${o.paymentStatus==='paid'?' is-paid':''}`}>{PAYMENT_STATUS_TEXT[o.paymentStatus||'unpaid']||o.paymentStatus}</span>
              </div>
              <small>{o.items.map(i=>`${i.name} (${i.size}×${i.quantity})`).join(', ')}</small>
              <small>{o.shippingInfo.fullName} · {o.shippingInfo.phone} · {o.paymentMethod.toUpperCase()}</small>
              <small>Chốt đơn: {formatOrderTime(o.createdAt)}</small>
              <small>Ngày giao dự kiến: {formatDeliveryDate(o.estimatedDelivery)}{o.tryOnJobId?' · Đã thử đồ AI':''}</small>
            </div>
            <div className="cart-line-end">
              <strong>{money(o.total)}</strong>
              {o.discount>0&&<small style={{color:'var(--accent-deep)'}}>-{money(o.discount)}</small>}
            </div>
          </div>
          <OrderStepper status={o.status}/>
          <div className="order-card-actions">
            {o.status==='pending_payment'&&o.paymentStatus!=='paid'&&['bank_transfer','momo'].includes(o.paymentMethod)&&<button type="button" className="btn btn-primary btn-sm" onClick={()=>setPayingOrderId(id=>id===o.orderId?'':o.orderId)}>{payingOrderId===o.orderId?'Ẩn QR':'Thanh toán QR'}</button>}
            {o.status==='pending_payment'&&o.paymentStatus!=='paid'&&o.paymentMethod==='card'&&<button type="button" className="btn btn-primary btn-sm" disabled={confirmingPayId===o.orderId} onClick={()=>confirmOrderPayment(o.orderId)}>{confirmingPayId===o.orderId?'Đang xác nhận...':'Xác nhận thanh toán thẻ'}</button>}
            {(o.status==='confirmed'||o.status==='shipped')&&<button type="button" className="btn btn-primary btn-sm" disabled={updatingStatusId===o.orderId} onClick={()=>updateOrderStatus(o.orderId,'delivered')}><PackageCheck size={14}/> {updatingStatusId===o.orderId?'Đang cập nhật...':'Đã nhận được hàng'}</button>}
            {['confirmed','pending_payment'].includes(o.status)&&o.paymentStatus!=='paid'&&<button type="button" className="btn btn-outline btn-sm order-cancel-btn" disabled={cancellingId===o.orderId} onClick={()=>cancelOrder(o.orderId)}>{cancellingId===o.orderId?'Đang hủy...':'Hủy đơn'}</button>}
          </div>
          {payingOrderId===o.orderId&&o.status==='pending_payment'&&<div style={{background:'#fffbeb',border:'1px solid #fde68a',borderRadius:'8px',padding:'12px',marginTop:'10px',textAlign:'center'}}>
            <strong style={{display:'block',marginBottom:'6px',color:'#92400e'}}>Quét mã QR để hoàn tất thanh toán đơn #{o.orderId.slice(0,8).toUpperCase()}</strong>
            <img src={buildPaymentQrUrl(o)} alt="Mã QR thanh toán" style={{width:'200px',maxWidth:'100%',borderRadius:'6px',margin:'0 auto'}}/>
            <p className="muted" style={{margin:'6px 0 8px',fontSize:'0.82rem'}}>Nội dung CK: <strong>FORME {o.orderId.slice(0,8).toUpperCase()}</strong></p>
            <button type="button" className="btn btn-primary btn-sm" disabled={confirmingPayId===o.orderId} onClick={()=>confirmOrderPayment(o.orderId)}>{confirmingPayId===o.orderId?'Đang xác nhận...':'Tôi đã chuyển khoản (Xác nhận)'}</button>
          </div>}
        </article>)}</div>}

        {hasAccountManage&&adminAccounts&&<section className="admin-accounts-section" style={{marginTop:'32px'}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:'12px',flexWrap:'wrap',marginBottom:'10px'}}>
            <div>
              <h2 style={{display:'flex',alignItems:'center',gap:'8px',margin:0}}><UserPlus size={19}/> Tài khoản nội bộ (Admin Kỹ thuật)</h2>
              <p className="muted" style={{margin:'4px 0 0'}}>Khởi tạo và theo dõi danh sách tài khoản quản trị (tech_admin, store_owner, store_staff).</p>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={()=>setCreateAccDialog(true)}><UserPlus size={14}/> Tạo tài khoản mới</button>
          </div>
          <div className="order-cards">
            {adminAccounts.filter(a=>isAnyAdmin(a.role)).map(acc=><article className="order-card" key={acc.id}>
              <div className="order-card-top">
                <div>
                  <strong>{acc.name}</strong>
                  <small>{acc.email}</small>
                </div>
                <span className="pay-pill is-paid">{ROLE_LABELS[acc.role] || acc.role}</span>
              </div>
            </article>)}
          </div>
        </section>}

        {hasAnyAdmin&&adminOrders&&(()=>{
          const totalAdminPages = Math.max(1, Math.ceil(adminOrders.length / ADMIN_ORDERS_PER_PAGE));
          const safeAdminPage = Math.min(Math.max(1, adminOrderPage), totalAdminPages);
          const pagedAdminOrders = adminOrders.slice((safeAdminPage - 1) * ADMIN_ORDERS_PER_PAGE, safeAdminPage * ADMIN_ORDERS_PER_PAGE);
          return <section className="admin-orders-section">
            <div style={{marginTop:'32px',display:'flex',justifyContent:'space-between',alignItems:'flex-end',gap:'12px',flexWrap:'wrap'}}>
              <div>
                <h2 style={{display:'flex',alignItems:'center',gap:'8px',margin:0}}><Shield size={19}/> {hasStoreOwner?'Sổ sách đơn hàng toàn hệ thống (Chỉ đọc)':'Quản lý vận đơn'}</h2>
                <p className="muted" style={{margin:'4px 0 12px'}}>{hasStoreOwner?'Theo dõi danh sách đơn hàng, trạng thái thanh toán và doanh thu (không thao tác chỉnh sửa).':'Cập nhật trạng thái vận chuyển, thanh toán và hủy đơn cho tất cả đơn hàng của khách.'}</p>
              </div>
              {adminOrders.length>0&&<small className="muted" style={{marginBottom:'12px'}}>Tổng {adminOrders.length} đơn · Trang {safeAdminPage}/{totalAdminPages}</small>}
            </div>
            {!adminOrders.length?<p className="muted">Chưa có đơn hàng nào.</p>:<>
              <div className="order-cards">{pagedAdminOrders.map(o=><article className="order-card" key={'adm-'+o.orderId}>
                <div className="order-card-top">
                  <div>
                    <div className="order-title-row">
                      <strong>Đơn #{o.orderId.slice(0,8).toUpperCase()}</strong>
                      <span className={`pay-pill${o.paymentStatus==='paid'?' is-paid':''}`}>{ORDER_STATUS_TEXT[o.status]||o.status} · {PAYMENT_STATUS_TEXT[o.paymentStatus||'unpaid']||o.paymentStatus}</span>
                    </div>
                    <small>{o.shippingInfo.fullName} · {o.shippingInfo.phone} · {o.shippingInfo.address}</small>
                    <small>{o.items.map(i=>`${i.name} (${i.size}×${i.quantity})`).join(', ')}</small>
                    <small>Chốt đơn: {formatOrderTime(o.createdAt)}</small>
                  </div>
                  <div className="cart-line-end"><strong>{money(o.total)}</strong><small>{o.paymentMethod.toUpperCase()}</small></div>
                </div>
                {hasStoreManage&&<div className="order-card-actions">
                  {o.status==='pending_payment'&&<button type="button" className="btn btn-primary btn-sm" disabled={confirmingPayId===o.orderId} onClick={()=>confirmOrderPayment(o.orderId)}><Check size={14}/> Xác nhận đã thanh toán</button>}
                  {o.status==='confirmed'&&<button type="button" className="btn btn-primary btn-sm" disabled={updatingStatusId===o.orderId} onClick={()=>updateOrderStatus(o.orderId,'shipped')}><Truck size={14}/> Giao cho vận chuyển</button>}
                  {o.status==='shipped'&&<button type="button" className="btn btn-primary btn-sm" disabled={updatingStatusId===o.orderId} onClick={()=>updateOrderStatus(o.orderId,'delivered')}><PackageCheck size={14}/> Hoàn tất giao &amp; thanh toán</button>}
                  {['confirmed','pending_payment'].includes(o.status)&&o.paymentStatus!=='paid'&&<button type="button" className="btn btn-outline btn-sm order-cancel-btn" disabled={cancellingId===o.orderId} onClick={()=>cancelOrder(o.orderId)}>{cancellingId===o.orderId?'Đang hủy...':'Hủy đơn'}</button>}
                  {o.status==='delivered'&&<span className="pay-pill is-paid"><Check size={12}/> Đã giao &amp; Đã thanh toán</span>}
                </div>}
              </article>)}</div>
              {totalAdminPages>1&&<nav aria-label="Phân trang vận đơn" style={{display:'flex',justifyContent:'center',alignItems:'center',gap:'6px',marginTop:'14px',flexWrap:'wrap'}}>
                <button type="button" className="btn btn-outline btn-sm" disabled={safeAdminPage<=1} onClick={()=>setAdminOrderPage(p=>Math.max(1,p-1))}><ArrowLeft size={14}/> Trước</button>
                {Array.from({length:totalAdminPages},(_,i)=>i+1).map(n=><button key={n} type="button" className={`btn btn-sm ${n===safeAdminPage?'btn-primary':'btn-outline'}`} aria-current={n===safeAdminPage?'page':undefined} onClick={()=>setAdminOrderPage(n)}>{n}</button>)}
                <button type="button" className="btn btn-outline btn-sm" disabled={safeAdminPage>=totalAdminPages} onClick={()=>setAdminOrderPage(p=>Math.min(totalAdminPages,p+1))}>Sau <ArrowRight size={14}/></button>
              </nav>}
            </>}
          </section>;
        })()}

        {hasAnyAdmin&&<section className="admin-inventory-section">
          <div className="admin-inventory-head">
            <div>
              <h2 style={{display:'flex',alignItems:'center',gap:'8px'}}><ShoppingBag size={19}/> {hasStoreOwner?'Theo dõi tồn kho (Chỉ đọc)':'Quản lý sản phẩm & tồn kho'}</h2>
              <p className="muted" style={{margin:'4px 0 0'}}>{hasStoreOwner?'Xem mức tồn kho theo từng size (chỉ đọc).':'Thêm sản phẩm mới hoặc chỉnh số lượng từng size / nhập thêm nhanh (+10).'}</p>
            </div>
            <div style={{display:'flex',gap:'8px',alignItems:'center',flexWrap:'wrap'}}>
              {hasStoreManage&&<button type="button" className="btn btn-primary btn-sm" onClick={()=>setAddProdDialog(true)}><Plus size={15}/> Thêm sản phẩm mới</button>}
              <input type="search" className="admin-inventory-search" value={invSearch} onChange={e=>setInvSearch(e.target.value)} placeholder="Tìm tên hoặc mã sản phẩm..." aria-label="Tìm sản phẩm trong kho"/>
            </div>
          </div>
          {!filteredInventory.length?<p className="muted">Không tìm thấy sản phẩm phù hợp.</p>:<div className="admin-inv-list">{filteredInventory.map(p=><article className="admin-inv-card" key={p.id}>
            <div className="admin-inv-top" style={{justifyContent:'space-between'}}>
              <div style={{display:'flex',gap:'12px',alignItems:'center',minWidth:0}}>
                <img src={p.image} alt={p.name}/>
                <div>
                  <strong>{p.name}</strong>
                  <small>{p.id} · {categoryNames[p.category]||p.category} · {money(p.price)} · Tổng kho: <b>{productTotalStock(p)}</b></small>
                </div>
              </div>
              {hasStoreManage&&<button type="button" className="btn btn-outline btn-sm" onClick={()=>setEditingProd(p)}><Pencil size={13}/> Sửa</button>}
            </div>
            <div className="admin-inv-sizes">{Object.entries(p.stock||{}).map(([size,qty])=>{
              const key=`${p.id}:${size}`;
              if (!hasStoreManage) {
                return <div className="admin-inv-size" key={key}>
                  <span className="admin-inv-size-label">Size {size}</span>
                  <strong>{qty}</strong>
                </div>;
              }
              const rawDraft=invDrafts[key];
              const value=rawDraft!==undefined?rawDraft:String(qty);
              const parsed=Number(value);
              const valid=value!==''&&Number.isInteger(parsed)&&parsed>=0&&parsed<=10000;
              const dirty=rawDraft!==undefined&&parsed!==qty;
              const busyCell=savingInvKey===key;
              return <div className="admin-inv-size" key={key}>
                <span className="admin-inv-size-label">Size {size}</span>
                <input type="number" min="0" max="10000" step="1" className="admin-inv-input" value={value} aria-label={`Tồn kho ${p.name} size ${size}`} onChange={e=>setInvDrafts(prev=>({...prev,[key]:e.target.value}))}/>
                <button type="button" className="btn btn-primary btn-sm" disabled={busyCell||!valid||!dirty} onClick={()=>updateInventory(p.id,size,{quantity:parsed},p.name)}>{busyCell?'...':'Lưu'}</button>
                <button type="button" className="btn btn-outline btn-sm" disabled={busyCell} title="Nhập thêm 10" onClick={()=>updateInventory(p.id,size,{delta:10},p.name)}><Plus size={12}/>10</button>
              </div>;
            })}</div>
          </article>)}</div>}
        </section>}
      </section>
    </div>{error&&<p className="error" role="alert">{error}</p>}
    {pwDialog&&<ChangePasswordDialog close={()=>setPwDialog(false)} notify={notify}/>}
    {addrDialog&&<AddressBookDialog addresses={session.addresses||[]} defaultName={session.user.name} close={()=>setAddrDialog(false)} onSave={onSaveAddresses}/>}
    {addProdDialog&&hasStoreManage&&<AddProductDialog close={()=>setAddProdDialog(false)} notify={notify} onCreated={()=>{onCatalogChange?.();api('/admin/overview').then(r=>setOverview(r)).catch(()=>{});}}/>}
    {editingProd&&hasStoreManage&&<AddProductDialog product={editingProd} close={()=>setEditingProd(null)} notify={notify} onCreated={()=>{onCatalogChange?.();api('/admin/overview').then(r=>setOverview(r)).catch(()=>{});}}/>}
    {createAccDialog&&hasAccountManage&&<CreateAccountDialog close={()=>setCreateAccDialog(false)} notify={notify} onCreated={acc=>{setAdminAccounts(list=>list?[...list,acc]:[acc]);api('/admin/overview').then(r=>setOverview(r)).catch(()=>{});}}/>}
  </main>;
  const headings = {
    login: 'Đăng nhập hoặc tạo tài khoản',
    register: 'Tạo tài khoản mới',
    verify: 'Xác thực email',
    forgot: 'Quên mật khẩu',
    reset: 'Đặt lại mật khẩu',
  };
  const goToShop = () => (onContinueGuest ? onContinueGuest() : navigate('/'));
  return <main className="auth-layout">
    <section className="brandside" aria-label="Giới thiệu FORME Studio">
      <img className="brandside__photo" src="/images/studio.jpg" alt="Người mẫu trong bộ sưu tập FORME Studio"/>
      <div className="brandside__scrim" aria-hidden="true"/>

      <button className="auth-backbtn" type="button" aria-label="Quay lại cửa hàng" onClick={goToShop}>
        <ArrowLeft size={20}/>
      </button>

      <div className="brandside__copy">
        <h2 className="brandside__title">Phong cách vừa vặn theo dáng bạn.</h2>
        <p className="brandside__body">Hơn cả mua sắm — lưu số đo vóc dáng, thử đồ AI trực tiếp và nhận gợi ý phối đồ cá nhân hóa cùng FORME Studio.</p>
        <button type="button" className="brandside__link" onClick={goToShop}>
          Khám phá cửa hàng
          <span className="arrow" aria-hidden="true"><ArrowRight size={17}/></span>
        </button>
      </div>
    </section>

    <section className="formside">
      <div className="form-col">
        <div className="auth-wordmark" aria-label="FORME Studio">
          <strong>FORME<span>°</span></strong>
        </div>

        <h1 className="auth-form-title">{headings[mode]}</h1>
        <hr className="auth-rule"/>

        {(mode==='login'||mode==='register')&&<div className="auth-mode-tabs" role="tablist" aria-label="Chế độ tài khoản">
          {[['login','Đăng nhập'],['register','Đăng ký']].map(([v,label])=><button key={v} type="button" role="tab" aria-selected={mode===v} aria-pressed={mode===v} className={mode===v?'is-current':''} onClick={()=>switchMode(v)}>{label}</button>)}
        </div>}

        {notice&&<p role="status" className="auth-notice">{notice}</p>}

        {(mode==='login'||mode==='register')&&<form className="auth-form" onSubmit={e=>{e.preventDefault();submit(Object.fromEntries(new FormData(e.currentTarget)),mode);}}>
          {mode==='register'&&<div className="auth-field">
            <label className="auth-label" htmlFor="auth-name">Tên của bạn</label>
            <input className="auth-input" id="auth-name" name="name" autoComplete="name" required minLength={2} maxLength={60} placeholder="Họ và tên"/>
          </div>}
          <div className="auth-field">
            <label className="auth-label" htmlFor="auth-email">Địa chỉ email</label>
            <input className="auth-input" id="auth-email" name="email" type="email" autoComplete="email" required value={pendingEmail} onChange={e=>setPendingEmail(e.target.value)} placeholder="ban@example.com"/>
          </div>
          <div className="auth-field">
            <label className="auth-label" htmlFor="auth-password">Mật khẩu</label>
            <span className="password-wrap">
              <input className="auth-input" id="auth-password" name="password" type={visible?'text':'password'} autoComplete={mode==='login'?'current-password':'new-password'} minLength={8} maxLength={128} required placeholder={mode==='register'&&cognitoOn?'Tối thiểu 8 ký tự (hoa, thường, số, ký tự đặc biệt)':'Tối thiểu 8 ký tự'}/>
              <IconButton label={visible?'Ẩn mật khẩu':'Hiện mật khẩu'} onClick={()=>setVisible(v=>!v)}>{visible?<EyeOff size={18}/>:<Eye size={18}/>}</IconButton>
            </span>
          </div>
          {error&&<p role="alert" className="error">{error}</p>}
          <button className="auth-btn auth-btn--primary" type="submit" disabled={busy}>
            {mode==='login'?'Tiếp tục đăng nhập':'Tạo tài khoản'}
          </button>
          {mode==='login'&&cognitoOn&&<div className="auth-sublinks">
            <button type="button" className="text-button" onClick={()=>switchMode('forgot')}>Quên mật khẩu?</button>
            <button type="button" className="text-button" onClick={()=>switchMode('verify')}>Nhập mã xác thực email</button>
          </div>}
        </form>}

        {mode==='verify'&&<form className="auth-form" onSubmit={submitVerify}>
          <div className="auth-field">
            <label className="auth-label" htmlFor="verify-email">Email đã đăng ký</label>
            <input className="auth-input" id="verify-email" name="email" type="email" autoComplete="email" required value={pendingEmail} onChange={e=>setPendingEmail(e.target.value)} placeholder="ban@example.com"/>
          </div>
          <div className="auth-field">
            <label className="auth-label" htmlFor="verify-code">Mã xác thực (6 chữ số)</label>
            <input className="auth-input" id="verify-code" name="code" inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="one-time-code" required placeholder="123456"/>
          </div>
          {error&&<p role="alert" className="error">{error}</p>}
          <button className="auth-btn auth-btn--primary" type="submit" disabled={busy}><MailCheck size={17}/> Xác thực email</button>
          <div className="auth-sublinks">
            <button type="button" className="text-button" disabled={busy} onClick={resendCode}>Gửi lại mã OTP</button>
            <button type="button" className="text-button" onClick={()=>switchMode('login')}>Quay lại đăng nhập</button>
          </div>
        </form>}

        {mode==='forgot'&&<form className="auth-form" onSubmit={submitForgot}>
          <div className="auth-field">
            <label className="auth-label" htmlFor="forgot-email">Email tài khoản</label>
            <input className="auth-input" id="forgot-email" name="email" type="email" autoComplete="email" required value={pendingEmail} onChange={e=>setPendingEmail(e.target.value)} placeholder="ban@example.com"/>
          </div>
          {error&&<p role="alert" className="error">{error}</p>}
          <button className="auth-btn auth-btn--primary" type="submit" disabled={busy}>Gửi mã đặt lại mật khẩu</button>
          <div className="auth-sublinks"><button type="button" className="text-button" onClick={()=>switchMode('login')}>Quay lại đăng nhập</button></div>
        </form>}

        {mode==='reset'&&<form className="auth-form" onSubmit={submitReset}>
          <div className="auth-field">
            <label className="auth-label" htmlFor="reset-email">Email tài khoản</label>
            <input className="auth-input" id="reset-email" name="email" type="email" autoComplete="email" required value={pendingEmail} onChange={e=>setPendingEmail(e.target.value)} placeholder="ban@example.com"/>
          </div>
          <div className="auth-field">
            <label className="auth-label" htmlFor="reset-code">Mã xác thực (6 chữ số)</label>
            <input className="auth-input" id="reset-code" name="code" inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="one-time-code" required placeholder="123456"/>
          </div>
          <div className="auth-field">
            <label className="auth-label" htmlFor="reset-password">Mật khẩu mới</label>
            <span className="password-wrap">
              <input className="auth-input" id="reset-password" name="newPassword" type={visible?'text':'password'} autoComplete="new-password" minLength={8} maxLength={128} required placeholder="Tối thiểu 8 ký tự (hoa, thường, số, ký tự đặc biệt)"/>
              <IconButton label={visible?'Ẩn mật khẩu':'Hiện mật khẩu'} onClick={()=>setVisible(v=>!v)}>{visible?<EyeOff size={18}/>:<Eye size={18}/>}</IconButton>
            </span>
          </div>
          {error&&<p role="alert" className="error">{error}</p>}
          <button className="auth-btn auth-btn--primary" type="submit" disabled={busy}>Cập nhật mật khẩu mới</button>
          <div className="auth-sublinks"><button type="button" className="text-button" onClick={()=>switchMode('login')}>Quay lại đăng nhập</button></div>
        </form>}

        <p className="auth-legal">Bằng việc đăng nhập hoặc tạo tài khoản thành viên FORME Studio, bạn đồng ý với Điều khoản sử dụng và Chính sách bảo mật của hệ thống.</p>
      </div>
    </section>
  </main>;
}
