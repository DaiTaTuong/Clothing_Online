import React,{useEffect,useRef,useState} from 'react';
import {ArrowRight, Bookmark, Check, ChevronRight, Eye, EyeOff, KeyRound, LogOut, MailCheck, Minus, Plus, Ruler, Shield, ShoppingBag, Trash2, UserRound} from 'lucide-react';
import {categoryNames,fitSize,measurements,money,sampleProfile,sizeGuide,styles,faceShapes,tones} from '../../../../shared/contracts/index.mjs';
import {api,tryUrl} from '../../app/api.js';
import {Dialog,Empty,IconButton,Link} from '../../components/ui/index.jsx';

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
export function Measurements({profile,change,sliders=false}) {
  return <div className={sliders?'measurements sliders':'measurements numeric'}>{Object.entries(measurements).map(([key,[label,min,max,unit]])=><label key={key}>
    <span>{label}{sliders&&<output>{profile[key]} {unit}</output>}</span>
    <input aria-label={label} type={sliders?'range':'number'} min={min} max={max} required value={profile[key]} onChange={e=>change(key,e.target.value===''?'':Number(e.target.value))}/>
    {!sliders&&<small>{unit}</small>}
  </label>)}</div>;
}
export function ProfileDialog({session,close,navigate,save}) {
  const [profile,setProfile]=useState(session.profile||sampleProfile),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const change=(key,v)=>setProfile(p=>({...p,[key]:v}));
  return <Dialog title="Hồ sơ vóc dáng" eyebrow="FORME° PROFILE" close={close}><form className="form-stack" onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');try{await save(profile);close();}catch(ex){setError(ex.message);}finally{setBusy(false);}}}>
    <Measurements profile={profile} change={change}/>
    <TonePicker value={profile.tone} onChange={v=>change('tone',v)}/>
    <label>Phong cách yêu thích<select value={profile.style} onChange={e=>change('style',e.target.value)}><option value="">Chưa chọn</option>{Object.entries(styles).map(([key,v])=><option key={key} value={key}>{v}</option>)}</select></label>
    <label>Dáng mặt <small>(tùy chọn)</small><select value={profile.faceShape} onChange={e=>change('faceShape',e.target.value)}><option value="">Chưa chọn</option>{Object.entries(faceShapes).map(([key,v])=><option key={key} value={key}>{v}</option>)}</select></label>
    {error&&<p role="alert" className="error">{error}</p>}
    <button className="btn btn-primary" disabled={busy}>Lưu hồ sơ <ArrowRight size={17}/></button>
    <Link className="text-button center" to={tryUrl()} navigate={navigate} onClick={close}>Mở phòng thử đồ</Link>
  </form></Dialog>;
}
export function SizeDialog({product:p,profile,close,navigate,add,showTry=true}) {
  const recommended=fitSize(p,profile), [size,setSize]=useState(recommended||''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  return <Dialog title={p.name} close={close} eyebrow={categoryNames[p.category]}><div className="size-product"><img src={p.image} alt={p.name}/><div><strong>{money(p.price)}</strong><p>{p.color} · {p.description}</p>{showTry&&<Link className="text-button" to={tryUrl(p.id)} navigate={navigate} onClick={close}>Thử đồ <ChevronRight size={14}/></Link>}</div></div>
    <div className="size-pick"><strong>Chọn size</strong></div>
    <div className="size-options">{Object.keys(sizeGuide).map(s=>{const n=p.stock?.[s]??0;return <button key={s} type="button" className={s===size?'current':''} disabled={!n} aria-pressed={s===size} onClick={()=>setSize(s)}>{s}</button>;})}</div>
    <details className="size-chart"><summary>Bảng size gợi ý</summary><table><thead><tr><th>Size</th><th>Chiều cao</th><th>Cân nặng</th></tr></thead><tbody>{Object.entries(sizeGuide).map(([s,g])=><tr key={s}><th>{s}</th><td>{p.sizeChart?.[s]?.height||g.height}</td><td>{p.sizeChart?.[s]?.weight||g.weight}</td></tr>)}</tbody></table><small>Gợi ý chọn size theo chiều cao và cân nặng; nếu phân vân giữa 2 size, hãy ưu tiên size lớn hơn.</small></details>
    {error&&<p role="alert" className="error">{error}</p>}
    <button className="btn btn-primary wide" disabled={!size||busy} onClick={async()=>{setBusy(true);setError('');try{await add(p,size);close();}catch(e){setError(e.message);}finally{setBusy(false);}}}><ShoppingBag size={17}/> Thêm vào giỏ</button>
  </Dialog>;
}
export function Cart({cart,session,close,update,onOrderCreated,notify,tryOnJobId,navigate}) {
  const [busy,setBusy]=useState(''),[error,setError]=useState('');
  const submitting=useRef(false);
  const [step,setStep]=useState('cart'); // 'cart' | 'checkout' | 'done'
  const [order,setOrder]=useState(null);
  const [shipping,setShipping]=useState({
    fullName: session?.user?.name || '',
    phone: '',
    address: '',
    note: '',
    paymentMethod: 'cod',
  });
  const categories = new Set(cart.items.map(i => i.product?.category).filter(Boolean));
  const discount = categories.size >= 2 ? Math.round(cart.total * 0.05) : 0;
  const finalTotal = Math.max(0, cart.total - discount);

  const apply=async(item,quantity)=>{
    setBusy(item.productId+item.size);setError('');
    try{await update(item,quantity);}catch(e){setError(e.message);}finally{setBusy('');}
  };

  async function submitCheckout(e) {
    e.preventDefault();
    if (submitting.current) return;
    submitting.current=true;
    setBusy('checkout');
    setError('');
    try {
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
        <p className="muted" style={{margin:'4px 0 0'}}>Ngày giao dự kiến: <strong>{formatDeliveryDate(order.estimatedDelivery)}</strong></p>
        <p className="muted" style={{margin:'4px 0 0'}}>Người nhận: {order.shippingInfo.fullName} · {order.shippingInfo.phone}</p>
        <p className="muted" style={{margin:'4px 0 0'}}>Địa chỉ: {order.shippingInfo.address}</p>
      </div>
      <div className="cart-total"><span>Tổng thanh toán</span><strong>{money(order.total)}</strong></div>
      {order.status!=='cancelled'&&['bank_transfer','momo'].includes(order.paymentMethod)&&<div style={{background:'#fff',border:'1px solid #e5e7eb',borderRadius:'8px',padding:'12px',textAlign:'center'}}>
        <strong style={{display:'block',marginBottom:'6px'}}>{order.paymentMethod==='momo'?'Quét mã QR thanh toán MoMo / VietQR':'Quét mã QR chuyển khoản ngân hàng'}</strong>
        <img src={buildPaymentQrUrl(order)} alt="Mã QR thanh toán đơn hàng" style={{width:'210px',maxWidth:'100%',borderRadius:'6px',border:'1px solid #f3f4f6'}}/>
        <p className="muted" style={{margin:'6px 0 0',fontSize:'0.82rem'}}>Nội dung CK: <strong>FORME {order.orderId.slice(0, 8).toUpperCase()}</strong></p>
        {order.paymentStatus!=='paid'&&<button type="button" style={{marginTop:'10px',width:'100%',padding:'8px 14px',borderRadius:'4px',fontWeight:600,border:'1px solid #1e5631',background:'#1e5631',color:'#fff',cursor:'pointer'}} disabled={busy==='pay'} onClick={async()=>{
          setBusy('pay');setError('');
          try {
            const res = await api(`/orders/${order.orderId}/confirm-payment`, 'POST', {});
            setOrder(res.order);
            notify?.(`Đã xác nhận thanh toán đơn ${order.orderId.slice(0, 8).toUpperCase()}.`);
          } catch (ex) { setError(ex.message); } finally { setBusy(''); }
        }}>{busy==='pay'?'Đang xác nhận...':'Tôi đã chuyển khoản (Xác nhận)'}</button>}
      </div>}
      {error&&<p role="alert" className="error">{error}</p>}
      {(order.status==='cancelled'||(['confirmed','pending_payment'].includes(order.status)&&order.paymentStatus!=='paid'))&&<button type="button" style={{...cancelBtnStyle(order.status==='cancelled'),width:'100%'}} disabled={order.status==='cancelled'||busy==='cancel'} onClick={async()=>{
        setBusy('cancel');setError('');
        try {
          const res = await api(`/orders/${order.orderId}/cancel`, 'PATCH');
          setOrder(res.order);
          notify?.(`Đã hủy đơn ${order.orderId.slice(0, 8).toUpperCase()} và hoàn tồn kho.`);
        } catch (ex) { setError(ex.message); } finally { setBusy(''); }
      }}>{order.status==='cancelled'?'Đã hủy đơn':busy==='cancel'?'Đang hủy đơn...':'Hủy đơn'}</button>}
      <button className="btn btn-primary wide" onClick={close}>Tiếp tục mua sắm <ArrowRight size={16}/></button>
    </div>
    : !cart.items.length ? <Empty title="Giỏ hàng đang trống"><button className="btn btn-primary" onClick={close}>Tiếp tục khám phá</button></Empty>
    : step==='checkout' ? <form className="form-stack" onSubmit={submitCheckout}>
      <label>Họ và tên người nhận<input required minLength={2} maxLength={80} placeholder="Nguyễn Xuân Tường" value={shipping.fullName} onChange={e=>setShipping(s=>({...s,fullName:e.target.value}))}/></label>
      <label>Số điện thoại<input required placeholder="0901234567" value={shipping.phone} onChange={e=>setShipping(s=>({...s,phone:e.target.value}))}/></label>
      <label>Địa chỉ giao hàng<input required minLength={5} maxLength={240} placeholder="Số nhà, đường, quận/huyện, tỉnh/thành" value={shipping.address} onChange={e=>setShipping(s=>({...s,address:e.target.value}))}/></label>
      <label>Phương thức thanh toán<select value={shipping.paymentMethod} onChange={e=>setShipping(s=>({...s,paymentMethod:e.target.value}))}>
        <option value="cod">Thanh toán khi nhận hàng (COD)</option>
        <option value="bank_transfer">Chuyển khoản ngân hàng</option>
        <option value="momo">Ví điện tử MoMo</option>
        <option value="card">Thẻ tín dụng / ghi nợ</option>
      </select></label>
      <label>Ghi chú <small>(tùy chọn)</small><input maxLength={240} placeholder="Giao giờ hành chính..." value={shipping.note} onChange={e=>setShipping(s=>({...s,note:e.target.value}))}/></label>
      <div className="cart-total"><span>Tạm tính ({cart.count} món)</span><strong>{money(cart.total)}</strong></div>
      {discount>0&&<div className="cart-total" style={{color:'#1e5631'}}><span>Ưu đãi phối set (5%)</span><strong>-{money(discount)}</strong></div>}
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
      {discount>0&&<div className="cart-total" style={{color:'#1e5631'}}><span>Ưu đãi phối set (5%)</span><strong>-{money(discount)}</strong></div>}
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
export function Account({session,products,navigate,onSession,onContinueGuest,editProfile,notify}) {
  const [mode,setMode]=useState('login'),[visible,setVisible]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [pendingEmail,setPendingEmail]=useState(''),[pwDialog,setPwDialog]=useState(false);
  const [history,setHistory]=useState(null),[orders,setOrders]=useState(null),[overview,setOverview]=useState(null);
  const [cancellingId,setCancellingId]=useState(''),[payingOrderId,setPayingOrderId]=useState(''),[confirmingPayId,setConfirmingPayId]=useState('');
  const cognitoOn = Boolean(session?.settings?.cognitoEnabled);
  useEffect(()=>{let active=true;setHistory(null);setOrders(null);setOverview(null);if(session?.user){api('/try-ons').then(r=>{if(active)setHistory(r.items);}).catch(e=>{if(active)setError(e.message);});api('/orders').then(r=>{if(active)setOrders(r.items);}).catch(e=>{if(active)setError(e.message);});if(session.user.role==='admin'&&session.settings.demoAdmin)api('/admin/overview').then(r=>{if(active)setOverview(r);}).catch(e=>{if(active)setError(e.message);});}return()=>{active=false;};},[session?.user?.id]);
  async function cancelOrder(orderId) {
    setCancellingId(orderId);setError('');
    try {
      const res = await api(`/orders/${orderId}/cancel`, 'PATCH');
      setOrders(list => list.map(o => o.orderId === orderId ? res.order : o));
      if (payingOrderId === orderId) setPayingOrderId('');
      notify?.(`Đã hủy đơn #${orderId.slice(0, 8).toUpperCase()} và hoàn tồn kho.`);
    } catch (e) { setError(e.message); } finally { setCancellingId(''); }
  }
  async function confirmOrderPayment(orderId) {
    setConfirmingPayId(orderId);setError('');
    try {
      const res = await api(`/orders/${orderId}/confirm-payment`, 'POST', {});
      setOrders(list => list.map(o => o.orderId === orderId ? res.order : o));
      setPayingOrderId('');
      notify?.(`Đã xác nhận thanh toán đơn #${orderId.slice(0, 8).toUpperCase()}.`);
    } catch (e) { setError(e.message); } finally { setConfirmingPayId(''); }
  }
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
      notify(type==='logout'?'Bạn đã đăng xuất.':type==='register'?'Đã tạo tài khoản.':'Đã đăng nhập.');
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
    <div className="page-head"><span className="eyebrow"><span/> FORME° ACCOUNT</span><h1>Chào {session.user.name}.</h1><p>{session.user.email}</p></div>
    <div className="account-layout">
      <div className="account-tools"><button className="account-row" onClick={editProfile}><Ruler size={19}/><span>Hồ sơ vóc dáng</span><ChevronRight size={17}/></button><button className="account-row" onClick={()=>setPwDialog(true)}><KeyRound size={19}/><span>Đổi mật khẩu</span><ChevronRight size={17}/></button><button className="account-row" disabled={busy} onClick={()=>submit(undefined,'logout')}><LogOut size={19}/><span>Đăng xuất</span><ChevronRight size={17}/></button>
        {overview&&<section className="admin-overview"><h2><Shield size={18}/> Quản trị demo</h2><dl><div><dt>Sản phẩm</dt><dd>{overview.products}</dd></div><div><dt>Tài khoản</dt><dd>{overview.accounts}</dd></div><div><dt>Lượt xử lý còn lưu</dt><dd>{overview.jobs}</dd></div></dl></section>}
      </div><section className="account-history"><h2>Lượt thử đã lưu</h2>{history===null?<p className="muted">Đang tải…</p>:!history.length?<Empty icon={Bookmark} title="Chưa lưu lượt thử nào"><Link className="btn btn-outline" to={tryUrl()} navigate={navigate}>Vào phòng thử đồ</Link></Empty>:<div className="history-grid">{history.map(j=>{const ids=(j.productIds?.length?j.productIds:[j.productId]).filter(Boolean);const title=ids.map(id=>products[id]?.name||id).join(' + ')||'Lượt thử';const link=ids.length>1?`/fitting-room?items=${encodeURIComponent(ids.join(','))}&look=${encodeURIComponent(j.jobId)}`:`${tryUrl(j.productId)}${j.productId?'&':'?'}look=${encodeURIComponent(j.jobId)}`;return <Link key={j.jobId} to={link} navigate={navigate} className="history-item"><img src={j.imageUrl} alt="Ảnh thử trang phục đã lưu"/><strong>{title}</strong><small>{j.mode==='ai'?'AI':'Minh họa 2D'}</small></Link>;})}</div>}
        <h2 style={{marginTop:'28px'}}>Đơn hàng gần đây</h2>
        {orders===null?<p className="muted">Đang tải…</p>:!orders.length?<p className="muted">Chưa có đơn hàng nào.</p>:<div className="cart-lines">{orders.map(o=><div key={o.orderId}>
          <article className="cart-line">
            <div><strong>Đơn #{o.orderId.slice(0,8).toUpperCase()}</strong><small>{o.items.map(i=>`${i.name} (${i.size}×${i.quantity})`).join(', ')}</small><small>{o.shippingInfo.fullName} · {o.paymentMethod.toUpperCase()} · {ORDER_STATUS_TEXT[o.status]||o.status} · {PAYMENT_STATUS_TEXT[o.paymentStatus||'unpaid']||o.paymentStatus}</small><small>Ngày giao dự kiến: {formatDeliveryDate(o.estimatedDelivery)}{o.tryOnJobId?' · Đã thử đồ AI':''}</small></div>
            <div className="cart-line-end">
              <strong>{money(o.total)}</strong>
              {o.discount>0&&<small style={{color:'#1e5631'}}>-{money(o.discount)}</small>}
              <div style={{display:'flex',gap:'6px',marginTop:'6px',flexWrap:'wrap',justifyContent:'flex-end'}}>
                {o.status==='pending_payment'&&o.paymentStatus!=='paid'&&['bank_transfer','momo'].includes(o.paymentMethod)&&<button type="button" style={{padding:'6px 10px',borderRadius:'4px',fontWeight:600,fontSize:'0.82rem',border:'1px solid #1e5631',background:'#1e5631',color:'#fff',cursor:'pointer'}} onClick={()=>setPayingOrderId(id=>id===o.orderId?'':o.orderId)}>{payingOrderId===o.orderId?'Ẩn QR':'Thanh toán QR'}</button>}
                {(o.status==='cancelled'||(['confirmed','pending_payment'].includes(o.status)&&o.paymentStatus!=='paid'))&&<button type="button" style={{...cancelBtnStyle(o.status==='cancelled'),padding:'6px 12px',fontSize:'0.82rem'}} disabled={o.status==='cancelled'||cancellingId===o.orderId} onClick={()=>cancelOrder(o.orderId)}>{o.status==='cancelled'?'Đã hủy đơn':cancellingId===o.orderId?'Đang hủy...':'Hủy đơn'}</button>}
              </div>
            </div>
          </article>
          {payingOrderId===o.orderId&&o.status==='pending_payment'&&<div style={{background:'#fffbeb',border:'1px solid #fde68a',borderRadius:'6px',padding:'12px',marginTop:'6px',textAlign:'center'}}>
            <strong style={{display:'block',marginBottom:'6px',color:'#92400e'}}>Quét mã QR để hoàn tất thanh toán đơn #{o.orderId.slice(0,8).toUpperCase()}</strong>
            <img src={buildPaymentQrUrl(o)} alt="Mã QR thanh toán" style={{width:'200px',maxWidth:'100%',borderRadius:'6px'}}/>
            <p className="muted" style={{margin:'6px 0 8px',fontSize:'0.82rem'}}>Nội dung CK: <strong>FORME {o.orderId.slice(0,8).toUpperCase()}</strong></p>
            <button type="button" style={{padding:'8px 16px',borderRadius:'4px',fontWeight:600,border:'1px solid #1e5631',background:'#1e5631',color:'#fff',cursor:'pointer'}} disabled={confirmingPayId===o.orderId} onClick={()=>confirmOrderPayment(o.orderId)}>{confirmingPayId===o.orderId?'Đang xác nhận...':'Tôi đã chuyển khoản (Xác nhận)'}</button>
          </div>}
        </div>)}</div>}
      </section>
    </div>{error&&<p className="error" role="alert">{error}</p>}
    {pwDialog&&<ChangePasswordDialog close={()=>setPwDialog(false)} notify={notify}/>}
  </main>;
  const headings = { login: 'Chào bạn.', register: 'Tạo tài khoản.', verify: 'Xác thực email.', forgot: 'Quên mật khẩu.', reset: 'Đặt lại mật khẩu.' };
  return <main className="shell auth-page"><div className="auth-photo"><img src="/images/studio.jpg" alt="Ảnh bộ sưu tập Forme Studio"/><span className="eyebrow">FORME° STUDIO / COLLECTION 01</span></div><section className="auth-content">
    <div className="eyebrow"><span/> FORME° ACCOUNT</div><h1>{headings[mode]}</h1>
    {(mode==='login'||mode==='register')&&<div className="segmented auth-tabs">{[['login','Đăng nhập'],['register','Đăng ký']].map(([v,label])=><button key={v} type="button" aria-pressed={mode===v} className={mode===v?'current':''} onClick={()=>switchMode(v)}>{label}</button>)}</div>}
    {notice&&<p role="status" style={{background:'#f0f7f2',border:'1px solid #c5e1cd',color:'#1e5631',borderRadius:'8px',padding:'10px 12px',fontSize:'0.92rem'}}>{notice}</p>}
    {(mode==='login'||mode==='register')&&<form className="form-stack" onSubmit={e=>{e.preventDefault();submit(Object.fromEntries(new FormData(e.currentTarget)),mode);}}>
      {mode==='register'&&<label>Tên của bạn<input name="name" autoComplete="name" required minLength={2} maxLength={60} placeholder="Họ và tên"/></label>}
      <label>Email<input name="email" type="email" autoComplete="email" required value={pendingEmail} onChange={e=>setPendingEmail(e.target.value)} placeholder="ban@example.com"/></label>
      <label>Mật khẩu<span className="password-wrap"><input name="password" type={visible?'text':'password'} autoComplete={mode==='login'?'current-password':'new-password'} minLength={8} maxLength={128} required placeholder={mode==='register'&&cognitoOn?'Tối thiểu 8 ký tự (hoa, thường, số, ký tự đặc biệt)':'Tối thiểu 8 ký tự'}/><IconButton label={visible?'Ẩn mật khẩu':'Hiện mật khẩu'} onClick={()=>setVisible(v=>!v)}>{visible?<EyeOff size={18}/>:<Eye size={18}/>}</IconButton></span></label>
      {error&&<p role="alert" className="error">{error}</p>}
      <button className="btn btn-primary" disabled={busy}><UserRound size={17}/> {mode==='login'?'Đăng nhập':'Đăng ký'} <ArrowRight size={17}/></button>
      {mode==='login'&&cognitoOn&&<div style={{display:'flex',justifyContent:'space-between',gap:'12px',flexWrap:'wrap'}}><button type="button" className="text-button" onClick={()=>switchMode('forgot')}>Quên mật khẩu?</button><button type="button" className="text-button" onClick={()=>switchMode('verify')}>Nhập mã xác thực email</button></div>}
    </form>}
    {mode==='verify'&&<form className="form-stack" onSubmit={submitVerify}>
      <label>Email đã đăng ký<input name="email" type="email" autoComplete="email" required value={pendingEmail} onChange={e=>setPendingEmail(e.target.value)} placeholder="ban@example.com"/></label>
      <label>Mã xác thực (6 chữ số)<input name="code" inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="one-time-code" required placeholder="123456"/></label>
      {error&&<p role="alert" className="error">{error}</p>}
      <button className="btn btn-primary" disabled={busy}><MailCheck size={17}/> Xác thực email <ArrowRight size={17}/></button>
      <div style={{display:'flex',justifyContent:'space-between',gap:'12px',flexWrap:'wrap'}}><button type="button" className="text-button" disabled={busy} onClick={resendCode}>Gửi lại mã OTP</button><button type="button" className="text-button" onClick={()=>switchMode('login')}>Quay lại đăng nhập</button></div>
    </form>}
    {mode==='forgot'&&<form className="form-stack" onSubmit={submitForgot}>
      <label>Email tài khoản<input name="email" type="email" autoComplete="email" required value={pendingEmail} onChange={e=>setPendingEmail(e.target.value)} placeholder="ban@example.com"/></label>
      {error&&<p role="alert" className="error">{error}</p>}
      <button className="btn btn-primary" disabled={busy}>Gửi mã đặt lại mật khẩu <ArrowRight size={17}/></button>
      <button type="button" className="text-button" onClick={()=>switchMode('login')}>Quay lại đăng nhập</button>
    </form>}
    {mode==='reset'&&<form className="form-stack" onSubmit={submitReset}>
      <label>Email tài khoản<input name="email" type="email" autoComplete="email" required value={pendingEmail} onChange={e=>setPendingEmail(e.target.value)} placeholder="ban@example.com"/></label>
      <label>Mã xác thực (6 chữ số)<input name="code" inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="one-time-code" required placeholder="123456"/></label>
      <label>Mật khẩu mới<span className="password-wrap"><input name="newPassword" type={visible?'text':'password'} autoComplete="new-password" minLength={8} maxLength={128} required placeholder="Tối thiểu 8 ký tự (hoa, thường, số, ký tự đặc biệt)"/><IconButton label={visible?'Ẩn mật khẩu':'Hiện mật khẩu'} onClick={()=>setVisible(v=>!v)}>{visible?<EyeOff size={18}/>:<Eye size={18}/>}</IconButton></span></label>
      {error&&<p role="alert" className="error">{error}</p>}
      <button className="btn btn-primary" disabled={busy}>Cập nhật mật khẩu mới <ArrowRight size={17}/></button>
      <button type="button" className="text-button" onClick={()=>switchMode('login')}>Quay lại đăng nhập</button>
    </form>}
    {session.settings.demoAdmin&&<button className="btn btn-outline wide demo-login" disabled={busy} onClick={()=>submit({email:'studio@forme.demo',password:'FormeStudio2026!'},'login')}><Shield size={17}/> Vào bằng tài khoản quản trị demo</button>}
    <button type="button" className="text-button" onClick={()=>onContinueGuest?onContinueGuest():navigate('/')}>Tiếp tục với tư cách khách <ChevronRight size={15}/></button>
  </section></main>;
}
