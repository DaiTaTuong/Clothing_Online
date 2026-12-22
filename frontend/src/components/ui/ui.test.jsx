import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { Link, IconButton, Empty, ProductCard, FavoritesDrawer, FilterBar } from './index.jsx';
import {
  calculateComboPricing,
  fitSize,
  bodyShape,
  formatSold,
  normalizeRole,
  isTechAdmin,
  isStoreOwner,
  isStoreStaff,
  isAnyAdmin,
  canManageStore,
  canManageAccounts,
} from '../../../../shared/contracts/index.mjs';

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = vi.fn();
  HTMLDialogElement.prototype.close = vi.fn();
});

const sampleProd = {
  id: 'rose-knit',
  name: 'Áo Len Cổ Tròn',
  category: 'tops',
  color: 'Hồng phấn',
  price: 490000,
  image: '/images/products/rose-knit.webp',
  badge: 'Mới',
  sold: 1250,
  stock: { S: 2, M: 5, L: 0 },
  form: 'classic',
};

describe('shared/contracts/index.mjs — Contracts & RBAC helpers', () => {
  it('calculateComboPricing [BVA]: 0 món, 1 danh mục (0%), 2 danh mục (5%), 3 danh mục (5%)', () => {
    expect(calculateComboPricing([])).toMatchObject({ subtotal: 0, discount: 0, total: 0, comboApplied: false });

    const single = calculateComboPricing([{ category: 'tops', price: 400000, quantity: 2 }]);
    expect(single.comboApplied).toBe(false);
    expect(single.discount).toBe(0);
    expect(single.total).toBe(800000);

    const two = calculateComboPricing([
      { category: 'tops', price: 400000, quantity: 1 },
      { category: 'bottoms', price: 600000, quantity: 1 },
    ]);
    expect(two.comboApplied).toBe(true);
    expect(two.discount).toBe(50000);
    expect(two.total).toBe(950000);

    const three = calculateComboPricing([
      { category: 'tops', price: 200000, quantity: 1 },
      { category: 'bottoms', price: 300000, quantity: 1 },
      { category: 'dresses', price: 500000, quantity: 1 },
    ]);
    expect(three.comboApplied).toBe(true);
    expect(three.discount).toBe(50000);
    expect(three.total).toBe(950000);
  });

  it('bodyShape, fitSize và formatSold [BVA]: kiểm tra đúng điểm biên 8/9, 20/21, 999/1000 và form relaxed', () => {
    expect(bodyShape(null)).toBe('');
    // Biên hiệu số hip - bust: 8 (không phải quả lê) vs 9 (quả lê)
    expect(bodyShape({ bust: 82, waist: 70, hip: 90 })).toBe('dáng thẳng');
    expect(bodyShape({ bust: 82, waist: 70, hip: 91 })).toBe('dáng quả lê');
    // Biên hiệu số bust - hip: 8 vs 9 (tam giác ngược)
    expect(bodyShape({ bust: 90, waist: 70, hip: 82 })).toBe('dáng thẳng');
    expect(bodyShape({ bust: 91, waist: 70, hip: 82 })).toBe('dáng tam giác ngược');
    // Biên hiệu số min(bust, hip) - waist: 20 (thẳng) vs 21 (đồng hồ cát)
    expect(bodyShape({ bust: 90, waist: 70, hip: 90 })).toBe('dáng thẳng');
    expect(bodyShape({ bust: 90, waist: 69, hip: 90 })).toBe('dáng đồng hồ cát');

    // Biên fitSize: null, XS (155/45), S (156/45), relaxed +2kg ease (58kg -> M thay vì L)
    const fullStockProd = { ...sampleProd, stock: { XS: 1, S: 1, M: 1, L: 1, XL: 1, '2XL': 1, '3XL': 1 } };
    expect(fitSize(fullStockProd, null)).toBeNull();
    expect(fitSize(fullStockProd, { height: 155, weight: 45 })).toBe('XS');
    expect(fitSize(fullStockProd, { height: 156, weight: 45 })).toBe('S');
    expect(fitSize(fullStockProd, { height: 162, weight: 58 })).toBe('L');
    expect(fitSize({ ...fullStockProd, form: 'relaxed' }, { height: 162, weight: 58 })).toBe('M');
    // Hết size gợi ý -> trả null
    expect(fitSize({ ...sampleProd, stock: { XS: 0, S: 0, M: 0, L: 0 } }, { height: 162, weight: 53 })).toBeNull();

    // Biên formatSold: 0, 999 vs 1000
    expect(formatSold(0)).toBe('0');
    expect(formatSold(999)).toBe('999');
    expect(formatSold(1000)).toBe('1,0k');
    expect(formatSold(1250)).toBe('1,3k');
  });

  it('RBAC helpers phân tách đúng A2/A3/A4/A5 và tương thích ngược admin -> tech_admin', () => {
    expect(normalizeRole('admin')).toBe('tech_admin');
    expect(isTechAdmin('admin')).toBe(true);
    expect(isTechAdmin('tech_admin')).toBe(true);
    expect(isStoreOwner('store_owner')).toBe(true);
    expect(isStoreStaff('store_staff')).toBe(true);

    expect(isAnyAdmin('member')).toBe(false);
    expect(isAnyAdmin('store_owner')).toBe(true);
    expect(canManageStore('tech_admin')).toBe(true);
    expect(canManageStore('store_staff')).toBe(true);
    expect(canManageStore('store_owner')).toBe(false);
    expect(canManageAccounts('tech_admin')).toBe(true);
    expect(canManageAccounts('store_staff')).toBe(false);
    expect(canManageAccounts('store_owner')).toBe(false);
  });
});

describe('frontend/src/components/ui/index.jsx', () => {
  it('Link điều hướng SPA khi click chuột trái', () => {
    const navigate = vi.fn();
    render(<Link to="/account" navigate={navigate}>Tài khoản</Link>);
    fireEvent.click(screen.getByText('Tài khoản'));
    expect(navigate).toHaveBeenCalledWith('/account');
  });

  it('ProductCard hiển thị sản phẩm, nút yêu thích, thêm giỏ và trạng thái hết hàng', () => {
    const onCart = vi.fn();
    const onDetail = vi.fn();
    const onToggleFavorite = vi.fn();
    const navigate = vi.fn();

    render(
      <ProductCard
        record={{ product: sampleProd, match: 'cao', reasons: ['Hợp dáng'] }}
        navigate={navigate}
        onCart={onCart}
        onDetail={onDetail}
        index={0}
        isFavorite={false}
        onToggleFavorite={onToggleFavorite}
        showSold
      />
    );
    expect(screen.getByText('Áo Len Cổ Tròn')).toBeInTheDocument();
    expect(screen.getByText(/Đã bán 1,3k/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Lưu Áo Len Cổ Tròn vào yêu thích'));
    expect(onToggleFavorite).toHaveBeenCalledWith(sampleProd);
    fireEvent.click(screen.getByLabelText('Thêm Áo Len Cổ Tròn vào giỏ'));
    expect(onCart).toHaveBeenCalledWith(sampleProd);
  });

  it('ProductCard khóa nút thêm giỏ khi hết hàng', () => {
    const outProd = { ...sampleProd, stock: { S: 0, M: 0 } };
    render(
      <ProductCard
        record={{ product: outProd, match: '', reasons: [] }}
        navigate={vi.fn()}
        onCart={vi.fn()}
        onDetail={vi.fn()}
        index={1}
      />
    );
    expect(screen.getByText('Hết hàng')).toBeInTheDocument();
    expect(screen.getByLabelText('Áo Len Cổ Tròn đã hết hàng')).toBeDisabled();
  });

  it('FavoritesDrawer [BVA]: 0 món (trống), 1 món (chưa hiện nút phối), 2 món (hiện nút phối), 5 món (URL cắt tối đa 4)', () => {
    const close = vi.fn();
    const { rerender } = render(
      <FavoritesDrawer items={[]} close={close} navigate={vi.fn()} onCart={vi.fn()} onDetail={vi.fn()} onRemove={vi.fn()} />
    );
    expect(screen.getByText('Chưa có sản phẩm yêu thích')).toBeInTheDocument();

    // Biên 1 món: không hiện nút phối thử
    rerender(
      <FavoritesDrawer items={[sampleProd]} close={close} navigate={vi.fn()} onCart={vi.fn()} onDetail={vi.fn()} onRemove={vi.fn()} />
    );
    expect(screen.queryByText('Phối thử các món đã lưu')).not.toBeInTheDocument();

    // Biên 2 món: bắt đầu hiện nút phối thử
    const p2 = { ...sampleProd, id: 'blue-jeans', name: 'Quần Jeans Xanh', category: 'bottoms' };
    rerender(
      <FavoritesDrawer items={[sampleProd, p2]} close={close} navigate={vi.fn()} onCart={vi.fn()} onDetail={vi.fn()} onRemove={vi.fn()} />
    );
    expect(screen.getByText('Phối thử các món đã lưu')).toBeInTheDocument();

    // Biên 5 món: link trySetUrl chỉ lấy tối đa 4 món đầu
    const five = [1, 2, 3, 4, 5].map(i => ({ ...sampleProd, id: `p${i}`, name: `SP ${i}` }));
    rerender(
      <FavoritesDrawer items={five} close={close} navigate={vi.fn()} onCart={vi.fn()} onDetail={vi.fn()} onRemove={vi.fn()} />
    );
    const link = screen.getByText('Phối thử các món đã lưu').closest('a');
    expect(link.getAttribute('href')).toBe('/fitting-room?items=p1%2Cp2%2Cp3%2Cp4');
  });

  it('FilterBar kích hoạt callback khi đổi danh mục và sắp xếp', () => {
    const change = vi.fn();
    render(<FilterBar filters={{ category: '', tone: '', occasion: '', sort: '' }} change={change} />);
    fireEvent.click(screen.getByText('Áo'));
    expect(change).toHaveBeenCalledWith('category', 'tops');
    fireEvent.change(screen.getByLabelText('Sắp xếp'), { target: { value: 'price-asc' } });
    expect(change).toHaveBeenCalledWith('sort', 'price-asc');
  });

  it('Empty và IconButton render đúng thuộc tính accessibility', () => {
    render(<Empty title="Trống"><IconButton label="Tải lại">R</IconButton></Empty>);
    expect(screen.getByText('Trống')).toBeInTheDocument();
    expect(screen.getByLabelText('Tải lại')).toBeInTheDocument();
  });
});
