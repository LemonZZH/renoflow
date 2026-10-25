import { Button, Result } from 'antd';
import { changeMode } from '@/services/session';
export default function Forbidden({
  customer = false,
}: {
  customer?: boolean;
}) {
  return (
    <Result
      status="403"
      title={customer ? '请使用客户身份进入' : '该页面仅限企业成员'}
      subTitle={
        customer
          ? '企业身份不能代替客户操作授权或确认。'
          : '请使用当前身份的客户装修空间。'
      }
      extra={
        <Button
          type="primary"
          onClick={() => changeMode(customer ? 'admin' : 'customer')}
        >
          {customer ? '返回公司工作台' : '返回客户体验'}
        </Button>
      }
    />
  );
}
