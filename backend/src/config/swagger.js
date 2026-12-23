// Konfigurasi spesifikasi OpenAPI 3.0 & skema Swagger UI.
// Memakai: src/config/env.js, membaca anotasi @openapi di src/routes/*.js; dipakai oleh: src/app.js.
const path = require('path');
const swaggerJsdoc = require('swagger-jsdoc');
const env = require('./env');

// Definisi metadata API, skema request/response, dan lokasi anotasi rute Swagger.
const options = {
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'MOKA Backend API',
      version: '1.0.0',
      description:
        'API portal MOKA (Mojang Jajaka Kabupaten Bogor) — mencakup User Management dan Pendaftaran Peserta. ' +
        'Untuk uji lokal, gunakan Google reCAPTCHA Test Key sehingga `recaptchaToken` boleh diisi string apa pun (mis. `test-token`).',
    },
    servers: [{ url: env.appBaseUrl }],
    tags: [
      { name: 'Auth / User Management' },
      { name: 'Participant / Pendaftaran' },
      { name: 'Participant / Portal' },
      { name: 'Documents & Templates' },
      { name: 'Committee / CMS Panitia' },
      { name: 'Schedule, Timeline & Announcements' },
      { name: 'Reports & Analytics' },
      { name: 'Theme & Branding' },
      { name: 'Assistant, ATS & Retention' },
    ],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      },
      schemas: {
        MessageResponse: {
          type: 'object',
          properties: { message: { type: 'string' } },
        },
        ErrorResponse: {
          type: 'object',
          properties: {
            message: { type: 'string', example: 'Validasi gagal' },
            errors: { type: 'object', additionalProperties: { type: 'string' } },
          },
        },
        User: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            name: { type: 'string', example: 'Siti Rahma Putri' },
            email: { type: 'string', format: 'email', example: 'siti.rahma@email.com' },
            role: { type: 'string', enum: ['participant', 'committee'] },
          },
        },
        RegisterRequest: {
          type: 'object',
          required: ['name', 'email', 'password', 'confirmPassword', 'recaptchaToken'],
          properties: {
            name: { type: 'string', example: 'Siti Rahma Putri' },
            email: { type: 'string', format: 'email', example: 'siti.rahma@email.com' },
            password: { type: 'string', example: 'PasswordKuat123!' },
            confirmPassword: { type: 'string', example: 'PasswordKuat123!' },
            recaptchaToken: { type: 'string', example: 'test-token' },
          },
        },
        EmailRecaptchaRequest: {
          type: 'object',
          required: ['email', 'recaptchaToken'],
          properties: {
            email: { type: 'string', format: 'email', example: 'siti.rahma@email.com' },
            recaptchaToken: { type: 'string', example: 'test-token' },
          },
        },
        LoginRequest: {
          type: 'object',
          required: ['email', 'password', 'recaptchaToken'],
          properties: {
            email: { type: 'string', format: 'email', example: 'siti.rahma@email.com' },
            password: { type: 'string', example: 'PasswordKuat123!' },
            recaptchaToken: { type: 'string', example: 'test-token' },
          },
        },
        LoginResponse: {
          type: 'object',
          properties: {
            message: { type: 'string', example: 'Login berhasil' },
            accessToken: { type: 'string' },
            tokenType: { type: 'string', example: 'Bearer' },
            expiresIn: { type: 'string', example: '1d' },
            user: { $ref: '#/components/schemas/User' },
          },
        },
        VerifyOtpRequest: {
          type: 'object',
          required: ['email', 'otp'],
          properties: {
            email: { type: 'string', format: 'email', example: 'siti.rahma@email.com' },
            otp: { type: 'string', example: '123456' },
          },
        },
        VerifyOtpResponse: {
          type: 'object',
          properties: {
            message: { type: 'string', example: 'Kode OTP valid. Silakan atur kata sandi baru.' },
            resetToken: { type: 'string', example: 'a1b2c3d4...' },
          },
        },
        MeResponse: {
          type: 'object',
          properties: {
            message: { type: 'string' },
            user: { $ref: '#/components/schemas/User' },
          },
        },
        ResetPasswordRequest: {
          type: 'object',
          required: ['email', 'newPassword', 'confirmPassword'],
          properties: {
            email: { type: 'string', format: 'email', example: 'siti.rahma@email.com' },
            otp: { type: 'string', example: '123456', description: 'Wajib diisi jika resetToken tidak dikirim' },
            resetToken: { type: 'string', description: 'Opsional: token dari /verify-otp (pengganti otp)' },
            newPassword: { type: 'string', example: 'PasswordBaru123!' },
            confirmPassword: { type: 'string', example: 'PasswordBaru123!' },
          },
        },
        Application: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            owner: { type: 'string', format: 'uuid' },
            fullName: { type: 'string', nullable: true, example: 'Siti Rahma Putri' },
            phone: { type: 'string', nullable: true, example: '081234567890' },
            category: { type: 'string', nullable: true, enum: ['Mojang', 'Jajaka'] },
            birthDate: { type: 'string', format: 'date', nullable: true, example: '2004-05-10' },
            height: { type: 'integer', nullable: true, example: 168 },
            weight: { type: 'number', nullable: true, example: 54 },
            education: { type: 'string', nullable: true, example: 'Mahasiswa D3 / D4 / S1' },
            district: { type: 'string', nullable: true, example: 'Cibinong' },
            address: { type: 'string', nullable: true, example: 'Jl. Tegar Beriman No. 1' },
            eligibility: { type: 'boolean' },
            status: { type: 'string', enum: ['draft', 'pending', 'accepted', 'rejected'] },
            lockedStatus: { type: 'boolean' },
            reviewNote: { type: 'string', nullable: true },
            requirementsConfirmed: { type: 'boolean' },
            decidedByName: { type: 'string', nullable: true },
            decidedAt: { type: 'string', format: 'date-time', nullable: true },
            submittedAt: { type: 'string', format: 'date-time', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        SaveApplicationRequest: {
          type: 'object',
          properties: {
            fullName: { type: 'string', example: 'Siti Rahma Putri' },
            phone: { type: 'string', example: '081234567890' },
            category: { type: 'string', enum: ['Mojang', 'Jajaka'] },
            birthDate: { type: 'string', format: 'date', example: '2004-05-10' },
            height: { type: 'integer', example: 168 },
            weight: { type: 'number', example: 54 },
            education: { type: 'string', example: 'Mahasiswa D3 / D4 / S1' },
            district: { type: 'string', example: 'Cibinong' },
            address: { type: 'string', example: 'Jl. Tegar Beriman No. 1' },
            eligibility: { type: 'boolean', example: true },
          },
        },
        SubmitApplicationRequest: {
          type: 'object',
          required: ['declaration'],
          properties: {
            declaration: { type: 'boolean', example: true },
          },
        },
        ApplicationResponse: {
          type: 'object',
          properties: {
            application: { $ref: '#/components/schemas/Application' },
            registrationClosed: { type: 'boolean' },
            registrationDeadline: { type: 'string', format: 'date-time', nullable: true },
            serverTime: { type: 'string', format: 'date-time' },
            documentsSummary: {
              type: 'object',
              properties: {
                uploadedKinds: { type: 'array', items: { type: 'string' } },
                missingKinds: { type: 'array', items: { type: 'string' } },
                uploadedCount: { type: 'integer' },
                requiredCount: { type: 'integer' },
              },
            },
          },
        },
        MokaDocument: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            owner: { type: 'string', format: 'uuid' },
            kind: { type: 'string', enum: ['portrait', 'fullBody', 'closeUp', 'identity', 'cv', 'certificate'] },
            originalName: { type: 'string', nullable: true },
            filename: { type: 'string', nullable: true },
            mimeType: { type: 'string', nullable: true },
            filesize: { type: 'integer', nullable: true },
            url: { type: 'string', nullable: true, description: 'Signed URL sementara (<= 5 menit)' },
            reviewStatus: { type: 'string', enum: ['uploaded', 'received'] },
            physicalVerified: { type: 'boolean' },
            revisionNumber: { type: 'integer' },
            previousVersion: { type: 'string', format: 'uuid', nullable: true },
            reviewedByName: { type: 'string', nullable: true },
            reviewedAt: { type: 'string', format: 'date-time', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        ProfilePhoto: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            owner: { type: 'string', format: 'uuid' },
            url: { type: 'string', nullable: true },
            filename: { type: 'string', nullable: true },
            mimeType: { type: 'string', nullable: true },
            filesize: { type: 'integer', nullable: true },
          },
        },
        SignedUrlResponse: {
          type: 'object',
          properties: {
            documentId: { type: 'string', format: 'uuid' },
            kind: { type: 'string' },
            filename: { type: 'string' },
            mimeType: { type: 'string' },
            url: { type: 'string' },
            expiresAt: { type: 'string', format: 'date-time' },
            expiresInSeconds: { type: 'integer', example: 300 },
          },
        },
        TemplateItem: {
          type: 'object',
          properties: {
            key: { type: 'string', example: 'cv' },
            name: { type: 'string', example: 'Template CV' },
            description: { type: 'string' },
            url: { type: 'string', example: '/templates/template-cv-dummy.pdf' },
            uploadRequired: { type: 'boolean' },
          },
        },
        Interview: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            date: { type: 'string', format: 'date-time' },
            location: { type: 'string' },
            sessionLabel: { type: 'string', nullable: true },
            link: { type: 'string', nullable: true },
            note: { type: 'string', nullable: true },
            attendanceRules: { type: 'string', nullable: true },
            status: { type: 'string', enum: ['draft', 'published', 'cancelled'] },
          },
        },
        ReviewHistory: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            owner: { type: 'string', format: 'uuid' },
            action: { type: 'string' },
            result: { type: 'string', nullable: true },
            note: { type: 'string', nullable: true },
            actorName: { type: 'string', nullable: true },
            recordedAt: { type: 'string', format: 'date-time' },
          },
        },
        TimelineItem: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            title: { type: 'string' },
            description: { type: 'string', nullable: true },
            startDate: { type: 'string', format: 'date-time', nullable: true },
            endDate: { type: 'string', format: 'date-time', nullable: true },
            sortOrder: { type: 'integer' },
            isPublished: { type: 'boolean' },
          },
        },
        ParticipantWorkspaceResponse: {
          type: 'object',
          properties: {
            user: { $ref: '#/components/schemas/User' },
            applications: { type: 'array', items: { $ref: '#/components/schemas/Application' } },
            documents: { type: 'array', items: { $ref: '#/components/schemas/MokaDocument' } },
            profilePhotos: { type: 'array', items: { $ref: '#/components/schemas/ProfilePhoto' } },
            reviewHistory: { type: 'array', items: { $ref: '#/components/schemas/ReviewHistory' } },
            interviews: { type: 'array', items: { $ref: '#/components/schemas/Interview' } },
            timelines: { type: 'array', items: { $ref: '#/components/schemas/TimelineItem' } },
            totalApplications: { type: 'integer' },
            serverTime: { type: 'string', format: 'date-time' },
            selectionResultViewed: { type: 'boolean' },
          },
        },
        SelectionResultResponse: {
          type: 'object',
          properties: {
            winner: { type: 'boolean' },
            status: { type: 'string', enum: ['accepted', 'rejected'] },
            name: { type: 'string' },
            category: { type: 'string', nullable: true },
            releasedAt: { type: 'string', format: 'date-time' },
            reviewNote: { type: 'string', nullable: true },
            firstView: { type: 'boolean' },
            interviews: { type: 'array', items: { $ref: '#/components/schemas/Interview' } },
            followUpInfo: { type: 'object', nullable: true },
          },
        },
        ReviewDocumentRequest: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['received'], default: 'received' },
            note: { type: 'string', nullable: true },
          },
        },
        PhysicalVerifyRequest: {
          type: 'object',
          properties: {
            verified: { type: 'boolean', example: true },
            note: { type: 'string', nullable: true },
          },
        },
        DecisionRequest: {
          type: 'object',
          required: ['status'],
          properties: {
            status: { type: 'string', enum: ['accepted', 'rejected'] },
            confirmRequirements: { type: 'boolean', example: true },
            note: { type: 'string', example: 'Wajib diisi jika status rejected' },
          },
        },
        CommitteeDashboardResponse: {
          type: 'object',
          properties: {
            activeSchedule: { type: 'object' },
            metrics: { type: 'object' },
            statusDistribution: { type: 'array', items: { type: 'object' } },
            pendingQueue: { type: 'array', items: { $ref: '#/components/schemas/Application' } },
            recentActivities: { type: 'array', items: { $ref: '#/components/schemas/ReviewHistory' } },
            serverTime: { type: 'string', format: 'date-time' },
          },
        },
        ScheduleSettingsRequest: {
          type: 'object',
          properties: {
            registrationDeadline: { type: 'string', format: 'date-time', nullable: true, example: '2026-12-30T23:59:00+07:00' },
            selectionReleaseAt: { type: 'string', format: 'date-time', nullable: true, example: '2027-01-05T10:00:00+07:00' },
            whatsappGroupUrl: { type: 'string', nullable: true, example: 'https://chat.whatsapp.com/contoh' },
            interviewRequirementsNote: { type: 'string', nullable: true },
            contactPersonName: { type: 'string', nullable: true },
            contactPersonInfo: { type: 'string', nullable: true },
          },
        },
        InterviewRequest: {
          type: 'object',
          required: ['date', 'location'],
          properties: {
            date: { type: 'string', format: 'date-time', example: '2027-01-10T09:00:00+07:00' },
            location: { type: 'string', example: 'Gedung Tegar Beriman, Cibinong' },
            sessionLabel: { type: 'string', nullable: true, example: 'Sesi Pagi' },
            link: { type: 'string', nullable: true, example: 'https://maps.google.com/?q=Cibinong' },
            note: { type: 'string', nullable: true },
            attendanceRules: { type: 'string', nullable: true },
            status: { type: 'string', enum: ['draft', 'published', 'cancelled'] },
          },
        },
        TimelineRequest: {
          type: 'object',
          required: ['title'],
          properties: {
            title: { type: 'string', example: 'Pendaftaran & Unggah Dokumen' },
            description: { type: 'string', nullable: true },
            startDate: { type: 'string', format: 'date-time', nullable: true },
            endDate: { type: 'string', format: 'date-time', nullable: true },
            sortOrder: { type: 'integer', default: 0 },
            isPublished: { type: 'boolean', default: true },
          },
        },
        PublishAnnouncementRequest: {
          type: 'object',
          required: ['message'],
          properties: {
            title: { type: 'string', example: 'Pengumuman Hasil Seleksi Administrasi MOKA' },
            message: { type: 'string', example: 'Silakan login ke portal MOKA untuk melihat hasil seleksi administrasi Anda.' },
            targetStatus: { type: 'string', enum: ['decided', 'accepted', 'rejected', 'all_submitted'], default: 'decided' },
            publishSelectionNow: { type: 'boolean', default: false },
          },
        },
        ThemeUpdateRequest: {
          type: 'object',
          properties: {
            presetId: { type: 'string', example: 'zamrud-bogor' },
            brand: { type: 'string', example: '#1b5e43' },
            cocoa: { type: 'string', example: '#173329' },
            canvas: { type: 'string', example: '#eaece4' },
            paper: { type: 'string', example: '#f8faf6' },
            accent: { type: 'string', example: '#c5d1bf' },
            eventYear: { type: 'string', example: '2026' },
            registrationNote: { type: 'string' },
          },
        },
        AssistantAskRequest: {
          type: 'object',
          required: ['question'],
          properties: {
            question: { type: 'string', example: 'Dokumen apa yang perlu disiapkan?' },
          },
        },
        RetentionRequest: {
          type: 'object',
          properties: {
            olderThanDays: { type: 'integer', default: 180, example: 180 },
            dryRun: { type: 'boolean', default: true, example: true },
          },
        },
      },
      responses: {
        BadRequest: {
          description: 'Validasi gagal / token tidak valid',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
        },
        Unauthorized: {
          description: 'Token autentikasi kosong, tidak valid, atau sesi telah berakhir (401)',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/MessageResponse' } } },
        },
        Forbidden: {
          description: 'Akses ditolak karena peran tidak mencukupi (403)',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/MessageResponse' } } },
        },
        TooManyRequests: {
          description: 'Terlalu banyak permintaan (rate limit)',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/MessageResponse' } } },
        },
      },
    },
  },
  // swagger-jsdoc memakai glob; di Windows path wajib forward slash.
  apis: [path.join(__dirname, '../routes/*.js').replace(/\\/g, '/')],
};

module.exports = swaggerJsdoc(options);
