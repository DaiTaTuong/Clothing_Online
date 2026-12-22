import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { Account, AddressBookDialog, Cart } from './Account.jsx';

const sampleProducts = {
  'rose-knit': {
    id: 'rose-knit',
    name: 'Áo Len Cổ Tròn',
    category: 'tops',
    color: 'Hồng',
    price: 490000,
    image: '/images/products/rose-knit.webp',
    stock: { S: 2, M: 5 },
  },
};

function mockApiForRole(role) {
  global.fetch = vi.fn().mockImplementation(async url => {
    const path = String(url);
    if (path.endsWith('/api/try-ons')) return { ok: true, status: 200, text: async () => JSON.stringify({ items: [] }) };
    if (path.endsWith('/api/orders')) return { ok: true, status: 200, text: async () => JSON.stringify({ items: [] }) };
    if (path.endsWith('/api/admin/orders')) return { ok: true, status: 200, text: async () => JSON.stringify({ items: [] }) };
    if (path.endsWith('/api/admin/overview')) {
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            role,
            products: 17,
            accounts: 4,
            jobs: 0,
            orders: 2,
            inventoryUnits: 120,
            revenue: 980000,
            paidRevenue: 490000,
            unpaidRevenue: 490000,
            deliveredOrders: 1,
            pendingOrders: 1,
            cancelledOrders: 0,
            ...(role === 'tech_admin' ? { settings: { aiEngine: 'catvton' } } : {}),
          }),
      };
    }
    if (path.endsWith('/api/admin/accounts')) {
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            accounts: [
              { id: '1', name: 'Nhóm FORME', email: 'studio@forme.demo', role: 'tech_admin' },
              { id: '2', name: 'Chủ cửa hàng', email: 'owner@forme.demo', role: 'store_owner' },
            ],
            total: 2,
          }),
      };
    }
    return { ok: true, status: 200, text: async () => '{}' };
  });
}

describe('frontend/src/features/shop/Account.jsx — Phân quyền UI 4 vai trò (A1–A5)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    HTMLDialogElement.prototype.showModal = vi.fn();
    HTMLDialogElement.prototype.close = vi.fn();
  });

  it('Guest (A1): hiển thị màn hình đăng nhập/đăng ký và link Quên mật khẩu khi bật Cognito', () => {
    render(
      <Account
        session={{ user: null, settings: { cognitoEnabled: true } }}
        products={sampleProducts}
        navigate={vi.fn()}
        onSession={vi.fn()}
        editProfile={vi.fn()}
        notify={vi.fn()}
      />
    );
    expect(screen.getByText('Đăng nhập hoặc tạo tài khoản')).toBeInTheDocument();
    expect(screen.getByText('Quên mật khẩu?')).toBeInTheDocument();
  });

  it('Store Owner (A4): chỉ thấy sổ sách & tồn kho CHỈ ĐỌC, không có nút Thêm/Sửa SP hay Tạo tài khoản', async () => {
    mockApiForRole('store_owner');
    render(
      <Account
        session={{ user: { id: 'u4', name: 'Chủ Cửa Hàng', email: 'owner@forme.demo', role: 'store_owner' }, addresses: [], settings: {} }}
        products={sampleProducts}
        navigate={vi.fn()}
        onSession={vi.fn()}
        editProfile={vi.fn()}
        notify={vi.fn()}
      />
    );
    await waitFor(() => expect(screen.getByText('Sổ sách & Báo cáo (Chỉ đọc)')).toBeInTheDocument());
    expect(screen.getByText('Theo dõi tồn kho (Chỉ đọc)')).toBeInTheDocument();
    expect(screen.queryByText('Thêm sản phẩm mới')).not.toBeInTheDocument();
    expect(screen.queryByText('Tạo tài khoản quản trị / nhân viên')).not.toBeInTheDocument();
  });

  it('Store Staff (A5): thấy nút Thêm/Sửa sản phẩm và vận hành cửa hàng, không thấy Tạo tài khoản nội bộ', async () => {
    mockApiForRole('store_staff');
    render(
      <Account
        session={{ user: { id: 'u5', name: 'Nhân Viên', email: 'staff@forme.demo', role: 'store_staff' }, addresses: [], settings: {} }}
        products={sampleProducts}
        navigate={vi.fn()}
        onSession={vi.fn()}
        editProfile={vi.fn()}
        notify={vi.fn()}
      />
    );
    await waitFor(() => expect(screen.getByText('Tổng quan cửa hàng')).toBeInTheDocument());
    expect(screen.getByText('Thêm sản phẩm mới')).toBeInTheDocument();
    expect(screen.queryByText('Tạo tài khoản quản trị / nhân viên')).not.toBeInTheDocument();
  });

  it('Technical Admin (A3): thấy đầy đủ Cấu hình kỹ thuật, Swagger UI, danh sách tài khoản nội bộ & nút Tạo tài khoản', async () => {
    mockApiForRole('tech_admin');
    render(
      <Account
        session={{ user: { id: 'u3', name: 'Admin Kỹ Thuật', email: 'studio@forme.demo', role: 'tech_admin' }, addresses: [], settings: {} }}
        products={sampleProducts}
        navigate={vi.fn()}
        onSession={vi.fn()}
        editProfile={vi.fn()}
        notify={vi.fn()}
      />
    );
    await waitFor(() => expect(screen.getByText('Quản trị kỹ thuật')).toBeInTheDocument());
    expect(screen.getByText('Tạo tài khoản quản trị / nhân viên')).toBeInTheDocument();
    expect(screen.getByText('Swagger UI')).toBeInTheDocument();
    expect(screen.getByText('Thêm sản phẩm mới')).toBeInTheDocument();
  });

  it('Member (A2) [Output-EP]: không hiển thị bất kỳ khu vực quản trị nào', async () => {
    mockApiForRole('member');
    render(
      <Account
        session={{ user: { id: 'u2', name: 'Khách Hàng', email: 'member@forme.demo', role: 'member' }, addresses: [], settings: {} }}
        products={sampleProducts}
        navigate={vi.fn()}
        onSession={vi.fn()}
        editProfile={vi.fn()}
        notify={vi.fn()}
      />
    );
    await waitFor(() => expect(screen.getByText('Chào Khách Hàng.')).toBeInTheDocument());
    expect(screen.queryByText('Quản trị kỹ thuật')).not.toBeInTheDocument();
    expect(screen.queryByText('Sổ sách & Báo cáo (Chỉ đọc)')).not.toBeInTheDocument();
    expect(screen.queryByText('Thêm sản phẩm mới')).not.toBeInTheDocument();
  });

  it('AddressBookDialog [BVA]: 0 địa chỉ (trống), 9 địa chỉ (bật nút thêm), 10 địa chỉ (khóa nút thêm)', () => {
    const mk = n =>
      Array.from({ length: n }, (_, i) => ({
        id: `a${i}`,
        fullName: `Nguoi ${i}`,
        phone: '0901234567',
        address: '123 Le Loi, Q1',
        label: 'Nhà riêng',
        isDefault: i === 0,
      }));
    const { rerender } = render(<AddressBookDialog addresses={[]} close={vi.fn()} onSave={vi.fn()} />);
    expect(screen.getByText('Chưa có địa chỉ nào')).toBeInTheDocument();

    rerender(<AddressBookDialog addresses={mk(9)} close={vi.fn()} onSave={vi.fn()} />);
    expect(screen.getByText('Thêm địa chỉ mới').closest('button')).not.toBeDisabled();

    rerender(<AddressBookDialog addresses={mk(10)} close={vi.fn()} onSave={vi.fn()} />);
    expect(screen.getByText('Thêm địa chỉ mới').closest('button')).toBeDisabled();
  });

  it('Cart [BVA]: 0 món (trống), 1 danh mục (0% giảm giá), 2 danh mục (tự giảm 5% combo)', () => {
    const pTop = sampleProducts['rose-knit'];
    const pBottom = { id: 'blue-jeans', name: 'Quần Jeans', category: 'bottoms', color: 'Xanh', price: 510000, image: '/images/products/blue-jeans.webp', stock: { M: 5 } };
    const { rerender } = render(<Cart cart={{ items: [], count: 0, total: 0 }} session={{ addresses: [] }} close={vi.fn()} update={vi.fn()} navigate={vi.fn()} />);
    expect(screen.getByText('Giỏ hàng đang trống')).toBeInTheDocument();

    rerender(
      <Cart
        cart={{ items: [{ productId: pTop.id, size: 'M', quantity: 1, subtotal: 490000, product: pTop }], count: 1, total: 490000 }}
        session={{ addresses: [] }}
        close={vi.fn()}
        update={vi.fn()}
        navigate={vi.fn()}
      />
    );
    expect(screen.queryByText(/Ưu đãi phối set \(5%\)/)).not.toBeInTheDocument();

    rerender(
      <Cart
        cart={{
          items: [
            { productId: pTop.id, size: 'M', quantity: 1, subtotal: 490000, product: pTop },
            { productId: pBottom.id, size: 'M', quantity: 1, subtotal: 510000, product: pBottom },
          ],
          count: 2,
          total: 1000000,
        }}
        session={{ addresses: [] }}
        close={vi.fn()}
        update={vi.fn()}
        navigate={vi.fn()}
      />
    );
    expect(screen.getByText(/Ưu đãi phối set \(5%\)/)).toBeInTheDocument();
  });
});
