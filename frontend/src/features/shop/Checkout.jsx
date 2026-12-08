import React, {useRef, useState} from 'react';
import {ArrowRight, Check, LoaderCircle} from 'lucide-react';
import {calculateComboPricing, money} from '../../../../shared/contracts/index.mjs';
import {api} from '../../app/api.js';
import {Empty, Link} from '../../components/ui/index.jsx';

export function Checkout({session, onSession, navigate, tryOnJobId, onOrderCreated}) {
  const [shippingInfo, setShippingInfo] = useState({fullName: session?.user?.name || '', phone: '', address: ''});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [order, setOrder] = useState(null);
  const submitting = useRef(false);

  async function submit(event) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await api('/orders', 'POST', {
        shippingInfo,
        paymentMethod: 'cod',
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
  if (order) return <main className="shell checkout-page">
    <section className="checkout-confirmation" role="status">
      <Check size={32}/><h1>Đặt hàng thành công</h1>
      <p>Mã đơn hàng: <strong>{order.orderId}</strong></p>
      <p>Thanh toán khi nhận hàng: <strong>{money(order.total)}</strong></p>
      <p>Giao đến {order.shippingInfo.fullName} · {order.shippingInfo.phone}</p>
      <p>{order.shippingInfo.address}</p>
      <Link className="btn btn-primary" to="/" navigate={navigate}>Tiếp tục mua sắm <ArrowRight size={16}/></Link>
    </section>
  </main>;

  const cart = session.cart;
  if (!cart?.items.length) return <main className="shell checkout-page">
    <Empty title="Giỏ hàng đang trống"><Link className="btn btn-primary" to="/" navigate={navigate}>Chọn sản phẩm</Link></Empty>
  </main>;
  const {discount, total} = calculateComboPricing(cart.items.map(item => ({category: item.product.category, unitPrice: item.product.price, quantity: item.quantity})));

  return <main className="shell checkout-page">
    <div className="page-head"><span className="eyebrow">FORME° CHECKOUT</span><h1>Tính tiền</h1><p>Kiểm tra giỏ hàng và thông tin nhận hàng trước khi đặt.</p></div>
    <div className="checkout-layout">
      <form className="checkout-panel form-stack" onSubmit={submit}>
        <h2>Thông tin giao hàng</h2>
        <fieldset className="checkout-fields" disabled={busy}>
          <label>Họ và tên<input autoComplete="name" required minLength={2} maxLength={80} value={shippingInfo.fullName} onChange={e=>setShippingInfo(s=>({...s,fullName:e.target.value}))}/></label>
          <label>Số điện thoại<input type="tel" autoComplete="tel" required minLength={9} maxLength={20} value={shippingInfo.phone} onChange={e=>setShippingInfo(s=>({...s,phone:e.target.value}))}/></label>
          <label>Địa chỉ nhận hàng<input autoComplete="street-address" required minLength={5} maxLength={240} value={shippingInfo.address} onChange={e=>setShippingInfo(s=>({...s,address:e.target.value}))}/></label>
        </fieldset>
        <div><h2>Phương thức thanh toán</h2><p className="muted">Thanh toán khi nhận hàng (COD)</p></div>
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
        {discount>0 && <div className="cart-total"><span>Ưu đãi phối set (5%)</span><strong>-{money(discount)}</strong></div>}
        <div className="cart-total"><span>Tổng cộng</span><strong>{money(total)}</strong></div>
        <Link className="text-button" to={'/fitting-room?items=' + encodeURIComponent([...new Set(cart.items.map(item => item.productId))].join(','))} navigate={navigate}>Quay lại phòng thử đồ</Link>
      </section>
    </div>
  </main>;
}
