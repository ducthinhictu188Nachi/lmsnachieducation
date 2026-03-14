import { DataProvider } from '../dataProvider';
import { User, Class, Subject, Topic, Lesson, Assignment, Test, Submission, Progress, Announcement } from '../types';

const GAS_URL = 'https://script.google.com/macros/s/AKfycbzp7zofgJQQeUZhuGtl8WOgLevXu4g-sr7ytPGTWGPQqdZyblLHB9QbabKNPti6p1lXQQ/exec';

let currentUser: User | null = null;

async function callGAS(action: string, payload: any = {}) {
  try {
    // Google Apps Script requires POST for data modification and doesn't support CORS well with fetch in some cases
    // but with 'no-cors' we can't see the response. 
    // However, for Web Apps deployed as 'Anyone', standard fetch usually works but might need to handle redirects.
    const response = await fetch(GAS_URL, {
      method: 'POST',
      body: JSON.stringify({ action, payload }),
    });
    
    const result = await response.json();
    if (!result.ok) throw new Error(result.error || 'Unknown error from GAS');
    return result.data;
  } catch (error) {
    console.error(`GAS Error (${action}):`, error);
    throw error;
  }
}

export const gasProvider: DataProvider = {
  login: async (username, role, password) => {
    const users = await callGAS('fetch_all').then(data => data.users || []);
    const user = users.find((u: User) => u.username === username && u.role === role && (!password || u.password === password));
    if (user) {
      currentUser = user;
      localStorage.setItem('lms_current_user', JSON.stringify(user));
      return user;
    }
    return null;
  },
  getCurrentUser: () => {
    if (currentUser) return currentUser;
    const stored = localStorage.getItem('lms_current_user');
    if (stored) {
      currentUser = JSON.parse(stored);
      return currentUser;
    }
    return null;
  },
  logout: () => {
    currentUser = null;
    localStorage.removeItem('lms_current_user');
  },

  getList: async <T>(resource: string, params?: any): Promise<T[]> => {
    const allData = await callGAS('fetch_all');
    let list = allData[resource] || [];
    
    if (params) {
      list = list.filter((item: any) => {
        for (const key in params) {
          if (item[key] !== params[key]) return false;
        }
        return true;
      });
    }
    return list;
  },
  getOne: async <T>(resource: string, id: string): Promise<T> => {
    const allData = await callGAS('fetch_all');
    const list = allData[resource] || [];
    const item = list.find((i: any) => i.id === id);
    if (!item) throw new Error('Not found');
    return item;
  },
  create: async <T>(resource: string, payload: any): Promise<T> => {
    const newItem = { ...payload, id: Math.random().toString(36).substr(2, 9) };
    await callGAS('upsert_record', { table: resource, record: newItem });
    return newItem;
  },
  update: async <T>(resource: string, id: string, payload: any): Promise<T> => {
    const record = { ...payload, id };
    await callGAS('upsert_record', { table: resource, record });
    return record as T;
  },
  delete: async (resource: string, id: string): Promise<void> => {
    await callGAS('delete_record', { table: resource, id });
  },

  submitAssignment: async (submission) => {
    const newSubmission: Submission = {
      ...submission,
      id: Math.random().toString(36).substr(2, 9),
      submittedAt: new Date().toISOString()
    };
    await callGAS('upsert_record', { table: 'submissions', record: newSubmission });
    return newSubmission;
  },
  gradeSubmission: async (submissionId, score, feedback) => {
    const submission = await gasProvider.getOne<Submission>('submissions', submissionId);
    const updated = { ...submission, score, feedback };
    await callGAS('upsert_record', { table: 'submissions', record: updated });
    return updated;
  },
  getStudentReport: async (studentId) => {
    return { message: 'Báo cáo học sinh từ Google Sheet' };
  },
  getClassReport: async (classId) => {
    return { message: 'Báo cáo lớp học từ Google Sheet' };
  }
};
