import { Button } from 'antd';
import { changeMode } from '@/services/session';

export default function Forbidden({
  customer = false,
}: {
  customer?: boolean;
}) {
  return (
    <main className="rf-status-page">
      <section className="rf-status-card">
        <h1 className="rf-status-code">403</h1>
        <h2>{customer ? '请使用客户身份进入' : '该页面仅限企业成员'}</h2>
        <p>
          {customer
            ? '企业身份不能代替客户操作授权或确认。'
            : '请使用当前身份的客户装修空间。'}
        </p>
        <Button
          type="primary"
          onClick={() => changeMode(customer ? 'admin' : 'customer')}
        >
          {customer ? '返回公司工作台' : '返回客户体验'}
        </Button>
      </section>
    </main>
  );
}
