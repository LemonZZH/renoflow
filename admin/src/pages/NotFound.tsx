import { Link, useModel } from '@umijs/max';
import { Button } from 'antd';

export default function NotFound() {
  const { initialState } = useModel('@@initialState');
  return (
    <main className="rf-status-page">
      <section className="rf-status-card">
        <h1 className="rf-status-code">404</h1>
        <h2>这里还没有页面</h2>
        <p>链接可能已更改，请回到工作区继续。</p>
        <Link
          to={initialState?.mode === 'customer' ? '/customer' : '/overview'}
        >
          <Button type="primary">返回工作区</Button>
        </Link>
      </section>
    </main>
  );
}
