export const API_ENDPOINTS = {
  auth: {
    register: '/auth/register',
    verifyRegistration: '/auth/verify-registration',
    resendOtp: '/auth/resend-otp',
    login: '/auth/login',
    registerGoogle: '/auth/register/google',
    loginGoogle: '/auth/login/google',
    logout: '/auth/logout',
    me: '/users/me',
  },
  users: {
    me: '/users/me',
    changePassword: '/users/me/password',
  },
  conversations: {
    list: '/conversations',
    create: '/conversations',
    detail: (id: string) => `/conversations/${id}`,
    fork: (id: string) => `/conversations/${id}/fork`,
    messages: (id: string) => `/conversations/${id}/messages`,
    messagesStream: (id: string) => `/conversations/${id}/messages/stream`,
    messageDetail: (conversationId: string, messageId: string) =>
      `/conversations/${conversationId}/messages/${messageId}`,
    attachments: (id: string) => `/conversations/${id}/attachments`,
    attachmentDetail: (id: string, attachmentId: string) =>
      `/conversations/${id}/attachments/${attachmentId}`,
    attachmentDownload: (id: string, attachmentId: string) =>
      `/conversations/${id}/attachments/${attachmentId}/download`,
  },
  citations: {
    verify: '/citations/verify',
  },
  admin: {
    users: '/admin/users',
    userDetail: (id: string) => `/admin/users/${id}`,
    userStatus: (id: string) => `/admin/users/${id}/status`,
    grantLawyer: (id: string) => `/admin/users/${id}/grant-lawyer`,
    aiEvaluations: '/admin/ai-evaluations',
    aiEvaluationSummary: '/admin/ai-evaluations/summary',
    aiEvaluationDetail: (id: string) => `/admin/ai-evaluations/${id}`,
  },
} as const
