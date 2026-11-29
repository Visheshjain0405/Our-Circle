import { api } from './api';

export const dashboardService = {
  async getDashboardData() {
    const res = await api.get('/api/v1/dashboard');
    return res.data;
  },
};
