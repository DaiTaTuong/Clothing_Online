import React, {useEffect, useState} from 'react';
import {ImagePlus, Plus} from 'lucide-react';
import {categoryNames, genders, occasionNames, productCuts, sizeGuide, styles} from '../../../../shared/contracts/index.mjs';
import {api} from '../../app/api.js';
import {Dialog} from '../../components/ui/index.jsx';

const sizes = Object.keys(sizeGuide);
const options = values => Object.entries(values).map(([key, label]) => <option value={key} key={key}>{label}</option>);

function readImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Không đọc được ảnh. Hãy chọn ảnh khác.'));
    reader.readAsDataURL(file);
  });
}

export function ProductDialog({close, onCreated}) {
  const [category, setCategory] = useState('tops');
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [stock, setStock] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const total = Object.values(stock).reduce((sum, qty) => sum + Number(qty), 0);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function choosePhoto(event) {
    const photo = event.target.files[0];
    if (!photo) return;
    event.target.value = '';
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(photo.type) || photo.size > 10 * 1024 * 1024) {
      setFile(null);
      setPreview('');
      setError('Chọn ảnh JPG, PNG hoặc WebP tối đa 10 MB.');
      return;
    }
    setFile(photo);
    setError('');
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const occasions = fields.getAll('occasions');
    if (!file) return setError('Chọn ảnh sản phẩm trước khi đăng bán.');
    if (!occasions.length) return setError('Chọn ít nhất một dịp mặc.');
    if (!total) return setError('Nhập số lượng cho ít nhất một size để đăng bán.');
    setError('');
    setBusy(true);
    try {
      const {product} = await api('/admin/products', 'POST', {
        ...Object.fromEntries(fields), price: Number(fields.get('price')), occasions,
        stock: Object.fromEntries(sizes.map(size => [size, Number(stock[size] || 0)])),
        image: await readImage(file),
      });
      onCreated(product);
    } catch (err) {
      setError(err.status || err.name === 'Error' ? err.message : 'Không thể đăng sản phẩm. Kiểm tra kết nối và thử lại.');
      setBusy(false);
    }
  }

  return <Dialog title="Thêm sản phẩm mới" eyebrow="KÊNH NGƯỜI BÁN" close={() => { if (!busy) close(); }}>
    <form className="form-stack product-form" onSubmit={submit} aria-busy={busy}>
      <fieldset disabled={busy} className="product-fields" onChange={event => { if (event.target.type !== 'file') setError(''); }}>
        <div className="product-basics">
          <div className="product-photo">
            <label className="product-upload">
              <input type="file" aria-label="Ảnh sản phẩm" accept="image/jpeg,image/png,image/webp" onChange={choosePhoto}/>
              {preview ? <img src={preview} alt="Xem trước ảnh sản phẩm"/> : <ImagePlus size={32} strokeWidth={1.5}/>}
              <span>{preview ? 'Đổi ảnh' : 'Chọn ảnh sản phẩm'}</span>
            </label>
            <small>JPG, PNG, WebP · Tối đa 10 MB</small>
            <small>Chọn ảnh rõ trang phục trên nền trơn để khách thử đồ.</small>
          </div>
          <div className="product-inputs">
            <label className="product-full">Tên sản phẩm<input required name="name" minLength={2} maxLength={100} placeholder="Áo sơ mi linen"/></label>
            <label>Giá bán (₫)<input required type="number" inputMode="numeric" name="price" min="1" max="2147483647" step="1" placeholder="450000"/></label>
            <div className="product-color">
              <label>Tên màu<input required name="color" maxLength={40} placeholder="Trắng ngà"/></label>
              <input type="color" name="hex" aria-label="Màu minh họa" title="Màu minh họa" defaultValue="#e4dcd0"/>
            </div>
            <label>Danh mục<select name="category" value={category} onChange={event => setCategory(event.target.value)}>{options(categoryNames)}</select></label>
            <label>Kiểu dáng<select key={category} name="cut">{options(productCuts[category])}</select></label>
            <label>Giới tính<select name="gender" defaultValue="unisex">{options(genders)}</select></label>
            <label>Phong cách<select name="form" defaultValue="classic">{options(styles)}</select></label>
            <div className="product-occasions product-full" role="group" aria-label="Dịp mặc">
              <strong>Dịp mặc</strong>
              {Object.entries(occasionNames).map(([key, label]) => <label key={key} className="check-label">
                <input type="checkbox" name="occasions" value={key} defaultChecked={key === 'casual'}/>{label}
              </label>)}
            </div>
          </div>
        </div>
        <label>Mô tả (tùy chọn)<textarea name="description" rows={2} maxLength={500} placeholder="Chất liệu, phom dáng và cách bảo quản…"/></label>
        <div role="group" aria-label="Tồn kho theo size">
          <div className="product-stock-title"><strong>Tồn kho theo size</strong><span>Tổng cộng {total} sản phẩm</span></div>
          <div className="product-stock">{sizes.map(size => <label key={size}>{size}
            <input type="number" inputMode="numeric" min="0" max="10000" step="1" placeholder="0" aria-label={'Tồn kho size ' + size}
              value={stock[size] ?? ''} onChange={event => setStock({...stock, [size]: event.target.value})}/>
          </label>)}</div>
        </div>
      </fieldset>
      <div className="product-submit">
        {error && <p className="error" role="alert">{error}</p>}
        <div className="product-actions-row">
          <button type="button" className="btn btn-outline" onClick={close} disabled={busy}>Hủy</button>
          <button type="submit" className="btn btn-primary" disabled={busy}><Plus size={17}/>{busy ? 'Đang đăng…' : 'Đăng bán'}</button>
        </div>
      </div>
    </form>
  </Dialog>;
}
