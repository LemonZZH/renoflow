import { Link, useModel } from '@umijs/max';
import { Button, Result } from 'antd';
export default function NotFound() {
  const { initialState } = useModel('@@initialState');
  return (
    <Result
      status="404"
      title="这里还没有页面"
      subTitle="链接可能已更改，请回到工作区继续。"
      extra={
        <Link
          to={initialState?.mode === 'customer' ? '/customer' : '/overview'}
        >
          <Button type="primary">返回工作区</Button>
        </Link>
      }
    />
  );
}
