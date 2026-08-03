import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

const resources = {
  vi: {
    translation: {
      app: {
        title: 'TIDE',
        description: 'Bảng kiểm tra kết nối dịch vụ.',
      },
      health: {
        loading: 'Đang kiểm tra kết nối...',
        connected: 'API đang hoạt động',
        unavailable: 'Không thể kết nối tới API',
        service: 'Dịch vụ',
        version: 'Phiên bản',
        status: 'Trạng thái',
        ready: 'Sẵn sàng',
      },
    },
  },
} as const;

void i18n.use(initReactI18next).init({
  resources,
  lng: 'vi',
  fallbackLng: 'vi',
  interpolation: {
    escapeValue: false,
  },
});

export default i18n;
