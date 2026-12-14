import React, {useEffect, useRef, useState} from 'react';
import {ArrowRight, Check, LoaderCircle, MapPin} from 'lucide-react';
import {calculateComboPricing, COMBO_DISCOUNT_RATE, money} from '../../../../shared/contracts/index.mjs';
import {api} from '../../app/api.js';
import {Empty, Link} from '../../components/ui/index.jsx';

const PAYMENT_STATUS_TEXT = {
  unpaid: 'Chưa thanh toán',
  processing: 'Đang trong giao dịch',
  paid: 'Đã thanh toán',
  failed: 'Lỗi giao dịch',
};
const cleanEnv = v => String(v || '').trim().replace(/^["'<]+|["'>]+$/g, '');
const buildPaymentQrUrl = order => {
  const bank = cleanEnv(import.meta.env.VITE_PAYMENT_BANK) || 'MB';
  const account = cleanEnv(import.meta.env.VITE_PAYMENT_ACCOUNT) || '0901234567';
  const name = cleanEnv(import.meta.env.VITE_PAYMENT_NAME) || 'FORME STUDIO';
  const info = `FORME ${order.orderId.slice(0, 8).toUpperCase()}`;
  return `https://img.vietqr.io/image/${encodeURIComponent(bank)}-${encodeURIComponent(account)}-compact2.png?amount=${order.total}&addInfo=${encodeURIComponent(info)}&accountName=${encodeURIComponent(name)}`;
};

export function Checkout({session, onSession, onSaveAddresses, navigate, tryOnJobId, onOrderCreated, onCatalogChange}) {
  const savedAddresses = session?.addresses || [];
  const defaultAddr = savedAddresses.find(a => a.isDefault) || savedAddresses[0] || null;
  const [shippingInfo, setShippingInfo] = useState({
    fullName: defaultAddr?.fullName || session?.user?.name || '',
    phone: defaultAddr?.phone || '',
    address: defaultAddr?.address || '',
  });
  const [selectedAddrId, setSelectedAddrId] = useState(defaultAddr?.id || '');
  const [saveForLater, setSaveForLater] = useState(!defaultAddr);
  const [paymentMethod, setPaymentMethod] = useState('cod');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [order, setOrder] = useState(null);
  const submitting = useRef(false);

  useEffect(() => {
    if (!defaultAddr || shippingInfo.phone || shippingInfo.address) return;
    setSelectedAddrId(defaultAddr.id);
    setShippingInfo({ fullName: defaultAddr.fullName, phone: defaultAddr.phone, address: defaultAddr.address });
    setSaveForLater(false);
  }, [defaultAddr?.id]);

  async function submit(event) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const cleanPhone = shippingInfo.phone.trim();
      if (!/^(\+84|0)[0-9]{8,10}$/.test(cleanPhone)) {
        throw new Error('Số điện thoại không hợp lệ (VD: 0901234567 hoặc +84901234567).');
      }
      if (saveForLater && onSaveAddresses) {
        const item = {
          id: selectedAddrId || `addr_${Date.now()}`,
          fullName: shippingInfo.fullName.trim(),
          phone: cleanPhone,
          address: shippingInfo.address.trim(),
          label: 'Nhà riêng',
          isDefault: true,
        };
        const base = savedAddresses.map(a => ({ ...a, isDefault: false }));
        const exists = base.some(a => a.id === item.id);
        const next = exists ? base.map(a => a.id === item.id ? item : a) : [item, ...base];
        try { await onSaveAddresses(next, false); } catch {}
      }
      const result = await api('/orders', 'POST', {
        shippingInfo,
        paymentMethod,
        ...(tryOnJobId ? {tryOnJobId} : {}),
      });
      onSession(current => ({...current, cart: result.cart}));
      onOrderCreated?.();
      setOrder(result.order);
    } catch (err) {
      setError(err.message || 'Chưa thể đặt hàng. Vui lòng thử lại.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  if (!session) return <main className="shell page-loading" aria-busy="true">Đang tải giỏ hàng…</main>;
  if (order) {
    const isCancelled = order.status === 'cancelled';
    const isPendingPayment = order.status === 'pending_payment';
    const deliveryDate = order.estimatedDelivery && /^\d{4}-\d{2}-\d{2}$/.test(order.estimatedDelivery)
      ? order.estimatedDelivery.split('-').reverse().join('/')
      : 'Dự kiến 3 ngày tới';
    const orderDate = order.createdAt ? new Date(order.createdAt) : null;
    const pad = n => String(n).padStart(2, '0');
    const orderTime = orderDate && !Number.isNaN(orderDate.getTime())
      ? `${pad(orderDate.getHours())}:${pad(orderDate.getMinutes())} · ${pad(orderDate.getDate())}/${pad(orderDate.getMonth() + 1)}/${orderDate.getFullYear()}`
      : '—';
    return <main className="shell checkout-page">
      <section className="checkout-confirmation" role="status">
        <Check size={32}/><h1>{isCancelled ? 'Đã hủy đơn hàng' : isPendingPayment ? 'Chờ thanh toán đơn hàng' : 'Đặt hàng thành công'}</h1>
        <p>Mã đơn hàng: <strong>{order.orderId}</strong></p>
        <p>Trạng thái đơn: <strong>{isCancelled ? 'Đã hủy' : isPendingPayment ? 'Chờ thanh toán' : 'Đã xác nhận'}</strong></p>
        <p>Trạng thái thanh toán: <strong>{PAYMENT_STATUS_TEXT[order.paymentStatus || 'unpaid'] || order.paymentStatus}</strong></p>
        <p>Thời điểm chốt đơn: <strong>{orderTime}</strong></p>
        <p>Ngày giao dự kiến: <strong>{deliveryDate}</strong></p>
        <p>Tổng thanh toán ({order.paymentMethod.toUpperCase()}): <strong>{money(order.total)}</strong></p>
        <p>Giao đến {order.shippingInfo.fullName} · {order.shippingInfo.phone}</p>
        <p>{order.shippingInfo.address}</p>
        {!isCancelled && ['bank_transfer', 'momo', 'card'].includes(order.paymentMethod) && (
          <div style={{margin:'16px auto',maxWidth:'280px',background:'#fff',border:'1px solid #e5e7eb',borderRadius:'8px',padding:'14px'}}>
            {order.paymentMethod === 'card' ? (
              <>
                <strong style={{display:'block',marginBottom:'8px'}}>Thanh toán thẻ ngân hàng</strong>
                <p className="muted" style={{margin:'0 0 8px',fontSize:'0.85rem'}}>Mã giao dịch: <strong>FORME {order.orderId.slice(0, 8).toUpperCase()}</strong></p>
              </>
            ) : (
              <>
                <strong style={{display:'block',marginBottom:'8px'}}>{order.paymentMethod === 'momo' ? 'Quét mã QR MoMo / VietQR' : 'Quét mã QR chuyển khoản ngân hàng'}</strong>
                <img src={buildPaymentQrUrl(order)} alt="Mã QR thanh toán đơn hàng" style={{width:'220px',maxWidth:'100%',borderRadius:'6px'}}/>
                <p className="muted" style={{margin:'8px 0 0',fontSize:'0.85rem'}}>Nội dung CK: <strong>FORME {order.orderId.slice(0, 8).toUpperCase()}</strong></p>
              </>
            )}
            {order.paymentStatus !== 'paid' && (
              <button
                type="button"
                disabled={busy}
                style={{marginTop:'10px',width:'100%',padding:'9px 14px',borderRadius:'4px',fontWeight:600,border:'1px solid #1e5631',background:'#1e5631',color:'#fff',cursor:'pointer'}}
                onClick={async () => {
                  setBusy(true); setError('');
                  try {
                    const res = await api(`/orders/${order.orderId}/confirm-payment`, 'POST', {});
                    setOrder(res.order);
                    onCatalogChange?.();
                  } catch (err) { setError(err.message || 'Không thể xác nhận thanh toán.'); }
                  finally { setBusy(false); }
                }}
              >
                {busy ? 'Đang xác nhận...' : order.paymentMethod === 'card' ? 'Xác nhận thanh toán thẻ' : 'Tôi đã chuyển khoản (Xác nhận)'}
              </button>
            )}
          </div>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div style={{display:'flex',gap:'12px',flexWrap:'wrap',justifyContent:'center',marginTop:'12px'}}>
          {(isCancelled || order.paymentStatus !== 'paid') && (
            <button
              type="button"
              disabled={isCancelled || busy}
              style={{
                padding: '10px 20px',
                borderRadius: '4px',
                fontWeight: 600,
                border: isCancelled ? '1px solid #d1d5db' : '1px solid #dc2626',
                background: isCancelled ? '#f3f4f6' : '#fff',
                color: isCancelled ? '#9ca3af' : '#dc2626',
                cursor: isCancelled ? 'not-allowed' : 'pointer',
              }}
              onClick={async () => {
                setBusy(true); setError('');
                try {
                  const res = await api(`/orders/${order.orderId}/cancel`, 'PATCH');
                  setOrder(res.order);
                  onCatalogChange?.();
                } catch (err) { setError(err.message || 'Không thể hủy đơn.'); }
                finally { setBusy(false); }
              }}
            >
              {isCancelled ? 'Đã hủy đơn' : busy ? 'Đang hủy...' : 'Hủy đơn'}
            </button>
          )}
          <Link className="btn btn-outline" to="/account" navigate={navigate}>Theo dõi đơn hàng</Link>
          <Link className="btn btn-primary" to="/" navigate={navigate}>Tiếp tục mua sắm <ArrowRight size={16}/></Link>
        </div>
      </section>
    </main>;
  }

  const cart = session.cart;
  if (!cart?.items.length) return <main className="shell checkout-page">
    <Empty title="Giỏ hàng đang trống"><Link className="btn btn-primary" to="/" navigate={navigate}>Chọn sản phẩm</Link></Empty>
  </main>;
  const {discount, total} = calculateComboPricing(cart.items.map(item => ({category: item.product.category, unitPrice: item.product.price, quantity: item.quantity})));
  const comboPercent = Math.round(COMBO_DISCOUNT_RATE * 100);

  return <main className="shell checkout-page">
    <div className="page-head"><span className="eyebrow">FORME° CHECKOUT</span><h1>Tính tiền</h1><p>Kiểm tra giỏ hàng và thông tin nhận hàng trước khi đặt.</p></div>
    <div className="checkout-layout">
      <form className="checkout-panel form-stack" onSubmit={submit}>
        <h2>Thông tin giao hàng</h2>
        {savedAddresses.length > 0 && <div className="addr-picker">
          {savedAddresses.map(a => <button key={a.id} type="button" className={`addr-pick-item${a.id === selectedAddrId ? ' is-selected' : ''}`} onClick={() => { setSelectedAddrId(a.id); setShippingInfo({ fullName: a.fullName, phone: a.phone, address: a.address }); setSaveForLater(false); }}>
            <div>
              <strong><MapPin size={13}/> {a.fullName} · {a.phone}</strong>
              {a.isDefault && <span className="addr-tag is-primary">Mặc định</span>}
            </div>
            <small>{a.address}</small>
          </button>)}
        </div>}
        <fieldset className="checkout-fields" disabled={busy}>
          <label>Họ và tên<input autoComplete="name" required minLength={2} maxLength={80} value={shippingInfo.fullName} onChange={e=>{setShippingInfo(s=>({...s,fullName:e.target.value}));setSaveForLater(true);}}/></label>
          <label>Số điện thoại<input type="tel" autoComplete="tel" required minLength={8} maxLength={20} value={shippingInfo.phone} onChange={e=>{setShippingInfo(s=>({...s,phone:e.target.value}));setSaveForLater(true);}}/></label>
          <label>Địa chỉ nhận hàng<input autoComplete="street-address" required minLength={5} maxLength={240} value={shippingInfo.address} onChange={e=>{setShippingInfo(s=>({...s,address:e.target.value}));setSaveForLater(true);}}/></label>
          <label className="check-label check-right" style={{margin:0}}><input type="checkbox" checked={saveForLater} onChange={e=>setSaveForLater(e.target.checked)}/> Lưu số điện thoại &amp; địa chỉ này làm mặc định cho lần sau</label>
        </fieldset>
        <div>
          <h2>Phương thức thanh toán</h2>
          <label>
            <select value={paymentMethod} onChange={e=>setPaymentMethod(e.target.value)} disabled={busy}>
              <option value="cod">Thanh toán khi nhận hàng (COD)</option>
              <option value="bank_transfer">Chuyển khoản ngân hàng (VietQR)</option>
              <option value="momo">Ví điện tử MoMo (QR)</option>
              <option value="card">Thẻ tín dụng / ghi nợ</option>
            </select>
          </label>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn-primary wide" disabled={busy}>
          {busy ? <LoaderCircle size={16} className="spin"/> : <ArrowRight size={16}/>}
          {busy ? 'Đang đặt hàng...' : 'Đặt hàng'}
        </button>
      </form>
      <section className="checkout-panel" aria-label="Đơn hàng của bạn">
        <h2>Đơn hàng của bạn ({cart.count} món)</h2>
        <p className="muted">Bao gồm các sản phẩm đã có trong giỏ hàng.</p>
        <div className="checkout-items">{cart.items.map(item=><article className="checkout-item" key={item.productId+item.size}>
          <img src={item.product.image} alt={item.product.name}/>
          <div><strong>{item.product.name}</strong><small>Size {item.size} · Số lượng {item.quantity}</small><strong>{money(item.subtotal)}</strong></div>
        </article>)}</div>
        <div className="cart-total"><span>Tạm tính</span><strong>{money(cart.total)}</strong></div>
        {discount>0 ? <div className="cart-total" style={{color:'#1e5631'}}><span>Ưu đãi phối set ({comboPercent}%)</span><strong>-{money(discount)}</strong></div> : <p className="combo-hint">Chọn thêm sản phẩm thuộc danh mục khác (Áo, Quần/Váy hoặc Đầm) để tự động giảm {comboPercent}% cho toàn đơn.</p>}
        <div className="cart-total"><span>Tổng cộng</span><strong>{money(total)}</strong></div>
        <Link className="text-button" to={'/fitting-room?items=' + encodeURIComponent([...new Set(cart.items.map(item => item.productId))].join(','))} navigate={navigate}>Quay lại phòng thử đồ</Link>
      </section>
    </div>
  </main>;
}
