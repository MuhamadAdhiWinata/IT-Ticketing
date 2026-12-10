import { defineStore } from 'pinia';
import type { WorkOwnershipFilter } from '~/types';
import { defaultWorkOwnership } from '~/utils/workOwnership';
import type { CategoryPhase, TicketAllowedActions } from '~/types';
import type { TriageMaster, SlaMaster, AppUser, Ticket, TicketAction, TicketActionOptions, CategoryItem, ProjectKendalaItem, SubmoduleItem, CompanyItem, DivisionItem, PendingAttachment, OptionMap } from '~/types';
import { useAuthStore } from '~/stores/auth';
import { refreshThemeTokens } from '~/composables/useCompany';
import { apiFetch } from '~/services/api';
import { useDutyStore } from '~/stores/duty';
import { setRbacMatrix, type RbacMatrix } from '~/utils/permissions';

export interface NavMenu { id: string; label: string; icon: string; section: string }

export const useAppStore = defineStore('app', {
  state: () => ({
    isLoaded: false,
    darkMode: false,
    activeTab: 'tracking',
    activeView: 'main' as 'main' | 'create-ticket' | 'ticket-detail',
    selectedTicketId: null as string | null,
    allowedActions: {} as Record<string, TicketAllowedActions | null>,
    allowedActionsError: {} as Record<string, string>,
    currentUser: null as AppUser | null,
    workOwnershipChoices: {} as Record<string, WorkOwnershipFilter>,
    tickets: [] as Ticket[],
    myTickets: [] as Ticket[],
    myTicketsLoading: false,
    myTicketsError: '',
    categories: [] as CategoryItem[],
    ticketFormMasterLoading: false,
    ticketFormMasterError: '',
    ticketFormOptions: {} as OptionMap,
    ticketFormOptionsCategoryId: '',
    ticketFormOptionsLoading: false,
    ticketFormOptionsError: '',
    ticketFormOptionsRequest: 0,
    ticketAwaitingAttachments: null as Ticket | null,
    ticketAttachmentQueue: [] as PendingAttachment[],
    triageMaster: null as TriageMaster | null,
    slaMaster: null as SlaMaster | null,
    projectKendala: [] as ProjectKendalaItem[],
    submodules: [] as SubmoduleItem[],
    companies: [] as CompanyItem[],
    divisions: [] as DivisionItem[],
    allUsers: [] as AppUser[],
    isCreateModalOpen: false,
    selectedTicket: null as Ticket | null,
    isSidebarCollapsed: false,
    isMobileSidebarOpen: false,
    successNotification: null as string | null,
    claims: [] as string[],
    navMenus: [] as NavMenu[],
    roleIds: [] as string[],
  }),

  getters: {
    workOwnershipFilter: (state): WorkOwnershipFilter => state.currentUser
      ? state.workOwnershipChoices[state.currentUser.id] ?? defaultWorkOwnership(state.currentUser.role) : 'ALL',
    phasesOf: (state) => (categoryId: string | null | undefined): CategoryPhase[] => state.categories.find(c => c.id === categoryId)?.phases ?? [],
  },
  actions: {
    setWorkOwnershipFilter(value: WorkOwnershipFilter) {
      if (this.currentUser) this.workOwnershipChoices[this.currentUser.id] = value;
    },
    async postTicketAction(ticketId: string, path: string, body: Record<string, unknown> = {}) {
      const ticket = this.selectedTicket?.id === ticketId ? this.selectedTicket : this.tickets.find(t => t.id === ticketId);
      await apiFetch(`/api/tickets/${ticketId}/${path}`, { method: 'POST', body: { ...body, from_phase: ticket?.phase?.id } });
      await this.refreshTicket(ticketId);
    },
    async loadAllowedActions(ticketId: string) {
      this.allowedActions[ticketId] = null;
      this.allowedActionsError[ticketId] = '';
      try {
        this.allowedActions[ticketId] = (await apiFetch<{ data: TicketAllowedActions }>(`/api/tickets/${ticketId}/allowed-actions`)).data;
      } catch {
        this.allowedActionsError[ticketId] = 'Aksi tiket gagal dimuat. Coba muat ulang.';
      }
    },
    async loadTicketFormMaster() {
      this.ticketFormMasterLoading = true;
      this.ticketFormMasterError = '';
      try {
        const [categories, projects, modules] = await Promise.all([
          apiFetch<{ data: CategoryItem[] }>('/api/categories'),
          apiFetch<{ data: ProjectKendalaItem[] }>('/api/project-kendala'),
          apiFetch<{ data: SubmoduleItem[] }>('/api/submodules'),
        ]);
        this.categories = categories.data;
        this.projectKendala = projects.data;
        this.submodules = modules.data;
      } catch {
        this.ticketFormMasterError = 'Master layanan gagal dimuat. Muat ulang sebelum menyimpan tiket.';
      } finally {
        this.ticketFormMasterLoading = false;
      }
    },

    async loadTicketFormOptions(categoryId: string) {
      const request = ++this.ticketFormOptionsRequest;
      this.ticketFormOptions = {};
      this.ticketFormOptionsCategoryId = '';
      this.ticketFormOptionsError = '';
      this.ticketFormOptionsLoading = !!categoryId;
      if (!categoryId) return;
      try {
        const res = await apiFetch<{ data: OptionMap }>(`/api/options?category_id=${encodeURIComponent(categoryId)}`);
        if (request !== this.ticketFormOptionsRequest) return;
        this.ticketFormOptions = res.data;
        this.ticketFormOptionsCategoryId = categoryId;
      } catch {
        if (request === this.ticketFormOptionsRequest) this.ticketFormOptionsError = 'Opsi layanan gagal dimuat. Coba muat ulang.';
      } finally {
        if (request === this.ticketFormOptionsRequest) this.ticketFormOptionsLoading = false;
      }
    },

    setSuccessNotification(msg: string | null) {
      this.successNotification = msg;
      if (msg) {
        setTimeout(() => {
          if (this.successNotification === msg) {
            this.successNotification = null;
          }
        }, 8000);
      }
    },

    // Master Dampak, Urgensi, Prioritas P1-P4 dan matriksnya (dipakai panel triase, dashboard, dan tab master).
    async loadTriageMaster() {
      try {
        this.triageMaster = (await apiFetch<{ data: TriageMaster }>('/api/triage-master')).data;
      } catch (e) {
        console.error('Gagal memuat master triase:', e);
      }
    },

    async loadSlaMaster(categoryId?: string | null) {
      try {
        this.slaMaster = (await apiFetch<{ data: SlaMaster }>(`/api/sla-master${categoryId ? `?category_id=${encodeURIComponent(categoryId)}` : ''}`)).data;
      } catch (e) {
        console.error('Gagal memuat master SLA:', e);
      }
    },

    // Klaim, matriks peran, dan menu sidebar dari DB (sebelum halaman dirender agar filter peran benar).
    async loadRbac() {
      try {
        const res = await apiFetch<{ success: boolean; data: { claims: string[]; matrix: RbacMatrix; menus: NavMenu[]; is_duty_active: boolean; current_duty_end_at: string | null; next_duty_start_at: string | null } }>('/api/rbac/me');
        setRbacMatrix(res.data.matrix);
        this.claims = res.data.claims;
        this.roleIds = Object.keys(res.data.matrix);
        this.navMenus = res.data.menus;
        useDutyStore().apply(res.data);
      } catch (e) {
        console.error('Gagal memuat hak akses:', e);
      }
    },

    async initApp() {
      const authStore = useAuthStore();
      this.currentUser = authStore.user;
      await this.loadRbac();
      await Promise.all([this.loadTriageMaster(), this.loadSlaMaster()]);

      const [usersRes, ticketsRes, catsRes, projectKendalaRes, submodsRes, prefsRes, companiesRes, divisionsRes] = await Promise.all([
        apiFetch<{ success: boolean; data: AppUser[] }>('/api/users').catch(() => null),
        apiFetch<{ success: boolean; data: Ticket[] }>('/api/tickets').catch(() => null),
        apiFetch<{ success: boolean; data: CategoryItem[] }>('/api/categories').catch(() => null),
        apiFetch<{ success: boolean; data: ProjectKendalaItem[] }>('/api/project-kendala').catch(() => null),
        apiFetch<{ success: boolean; data: SubmoduleItem[] }>('/api/submodules').catch(() => null),
        apiFetch<{ success: boolean; data: { darkMode: boolean | null } }>('/api/user/preferences').catch(() => null),
        apiFetch<{ success: boolean; data: CompanyItem[] }>('/api/companies').catch(() => null),
        apiFetch<{ success: boolean; data: DivisionItem[] }>('/api/divisions').catch(() => null),
      ]);

      if (usersRes) this.allUsers = usersRes.data;
      if (ticketsRes) this.tickets = ticketsRes.data;
      if (catsRes) this.categories = catsRes.data;
      if (projectKendalaRes) this.projectKendala = projectKendalaRes.data;
      if (submodsRes) this.submodules = submodsRes.data;
      if (companiesRes) this.companies = companiesRes.data;
      if (divisionsRes) this.divisions = divisionsRes.data;
      if (prefsRes) {
        const stored = prefsRes.data.darkMode;
        if (typeof document !== 'undefined') {
          if (stored === null) {
            // Belum pernah memilih: terang, dan jangan mengunci lewat localStorage.
            this.darkMode = false;
            document.documentElement.classList.remove('dark');
            refreshThemeTokens();
          } else {
            this.darkMode = stored;
            document.documentElement.classList.toggle('dark', this.darkMode);
            refreshThemeTokens();
            // Sinkronkan localStorage: plugin membacanya sebelum render, jadi bila
            // dibiarkan basi, muat ulang berikutnya memasang arah tema lawan dulu
            // lalu melompat (kilatan) saat initApp menerapkan preferensi server.
            localStorage.setItem('darkMode', this.darkMode ? '1' : '0');
          }
        } else {
          this.darkMode = stored ?? false;
        }
      }

      this.loadStateFromUrl();
      this.isLoaded = true;
    },

    async refetchTickets() {
      try {
        const res = await apiFetch<{ success: boolean; data: Ticket[] }>('/api/tickets');
        this.tickets = res.data;
      } catch (e) {
        console.error('Failed to refetch tickets:', e);
      }
    },

    async fetchMyTickets() {
      this.myTicketsLoading = true;
      this.myTicketsError = '';
      try {
        const res = await apiFetch<{ success: boolean; data: Ticket[] }>('/api/tickets/mine');
        this.myTickets = res.data;
      } catch (e) {
        console.error('Failed to fetch my tickets:', e);
        this.myTicketsError = 'Tiket Anda gagal dimuat. Coba muat ulang.';
      } finally {
        this.myTicketsLoading = false;
      }
    },

    async refetchMasterData() {
      try {
        const [catsRes, projectKendalaRes, submodsRes, allUsersRes, companiesRes, divisionsRes] = await Promise.all([
          apiFetch<{ success: boolean; data: CategoryItem[] }>('/api/categories'),
          apiFetch<{ success: boolean; data: ProjectKendalaItem[] }>('/api/project-kendala'),
          apiFetch<{ success: boolean; data: SubmoduleItem[] }>('/api/submodules'),
          apiFetch<{ success: boolean; data: AppUser[] }>('/api/users'),
          apiFetch<{ success: boolean; data: CompanyItem[] }>('/api/companies'),
          apiFetch<{ success: boolean; data: DivisionItem[] }>('/api/divisions'),
        ]);
        this.categories = catsRes.data;
        this.projectKendala = projectKendalaRes.data;
        this.submodules = submodsRes.data;
        this.allUsers = allUsersRes.data;
        this.companies = companiesRes.data;
        this.divisions = divisionsRes.data;
      } catch (e) {
        console.error('Failed to refetch master data:', e);
      }
    },

    async refetchAll() {
      await Promise.all([this.refetchTickets(), this.refetchMasterData()]);
    },

    async toggleDarkMode() {
      this.darkMode = !this.darkMode;
      document.documentElement.classList.toggle('dark', this.darkMode);
      refreshThemeTokens();
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('darkMode', this.darkMode ? '1' : '0');
      }
      try {
        await apiFetch('/api/user/preferences', {
          method: 'PUT',
          body: { darkMode: this.darkMode },
        });
      } catch (e) {
        console.error('Failed to update dark mode preference:', e);
      }
    },

    setActiveTab(tab: string) {
      this.activeTab = tab;
      this.activeView = 'main';
      this.selectedTicketId = null;
      this.selectedTicket = null;
      this.isMobileSidebarOpen = false;
      this.pushHistoryState();
    },

    toggleSidebar() {
      this.isSidebarCollapsed = !this.isSidebarCollapsed;
    },

    toggleMobileSidebar() {
      this.isMobileSidebarOpen = !this.isMobileSidebarOpen;
    },

    closeMobileSidebar() {
      this.isMobileSidebarOpen = false;
    },

    openCreateTicket() {
      this.activeView = 'create-ticket';
      this.pushHistoryState();
    },

    async openTicketDetail(ticketId: string) {
      this.selectedTicketId = ticketId;
      try {
        const res = await apiFetch<{ success: boolean; data: Ticket }>(`/api/tickets/${ticketId}`);
        this.selectedTicket = res.data;
        this.activeView = 'ticket-detail';
        await this.loadAllowedActions(ticketId);
        this.pushHistoryState();
      } catch (e) {
        console.error(`Failed to fetch ticket ${ticketId}:`, e);
        this.selectedTicket = null;
        this.backToMainView();
      }
    },

    backToMainView() {
      this.activeView = 'main';
      this.selectedTicketId = null;
      this.selectedTicket = null;
      this.pushHistoryState();
    },

    pushHistoryState() {
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        // Only add query params if not default state
        const isDefault = this.activeTab === 'tracking' && this.activeView === 'main' && !this.selectedTicketId;

        if (isDefault) {
          url.search = '';
        } else {
          url.searchParams.set('tab', this.activeTab);
          url.searchParams.set('view', this.activeView);
          if (this.selectedTicketId) {
            url.searchParams.set('ticketId', this.selectedTicketId);
          }
        }
        window.history.pushState({ view: this.activeView, tab: this.activeTab, ticketId: this.selectedTicketId }, '', url.toString());
      }
    },

    loadStateFromUrl() {
      if (typeof window !== 'undefined') {
        const urlParams = new URLSearchParams(window.location.search);
        const tab = urlParams.get('tab');
        const view = urlParams.get('view');
        const ticketId = urlParams.get('ticketId');

        if (tab) this.activeTab = tab;
        if (view) this.activeView = view as 'main' | 'create-ticket' | 'ticket-detail';
        if (ticketId) {
          this.selectedTicketId = ticketId;
        }
      }
    },

    setCreateModalOpen(isOpen: boolean) {
      this.isCreateModalOpen = isOpen;
    },

    setSelectedTicket(ticket: Ticket | null) {
      this.selectedTicket = ticket;
      if (ticket) void this.loadAllowedActions(ticket.id);
    },

    async addTicket(ticketPayload: Record<string, any>, shouldIssue: boolean, behalfUserId?: string | null, attachmentCount?: number): Promise<Ticket | null> {
      if (!this.currentUser) return null;

      try {
        const res = await apiFetch<{ success: boolean; data: Ticket }>('/api/tickets', {
          method: 'POST',
          body: { ...ticketPayload, shouldIssue, behalfUserId, attachmentCount: attachmentCount ?? 0 },
        });

        const newTicket = res.data;
        this.tickets = [newTicket, ...this.tickets];
        return newTicket;
      } catch (e: any) {
        // Pesan validasi server (400) ditampilkan apa adanya oleh pemanggil.
        throw new Error(e?.data?.statusMessage || e?.statusMessage || 'Gagal membuat tiket');
      }
    },

    async updateTicketAssignee(ticketId: string, userId: string) {
      const user = this.allUsers.find(u => u.id === userId);
      try {
        await apiFetch(`/api/tickets/${ticketId}/assignee`, {
          method: 'PATCH',
          body: { userId, userName: user?.name },
        });
        this.tickets = this.tickets.map(t => t.id === ticketId ? { ...t, assignedTo: userId, assignedToName: user?.name } : t);
        if (this.selectedTicket?.id === ticketId) {
          this.selectedTicket = { ...this.selectedTicket, assignedTo: userId, assignedToName: user?.name };
        }
        await this.loadAllowedActions(ticketId);
      } catch (e) {
        console.error('Failed to update assignee:', e);
      }
    },

    async saveWorklogNote(ticketId: string, stageKey: string, notes: string, pendingFiles?: PendingAttachment[]) {
      if (!this.currentUser) return;
      try {
        let res: { success: boolean; data: Ticket };

        if (pendingFiles && pendingFiles.length > 0) {
          const fd = new FormData();
          fd.append('stageKey', stageKey);
          fd.append('description', notes);
          for (const pf of pendingFiles) {
            fd.append('files', pf.file);
          }
          res = await apiFetch<{ success: boolean; data: Ticket }>(`/api/tickets/${ticketId}/worklogs`, {
            method: 'POST',
            body: fd,
          });
        } else {
          res = await apiFetch<{ success: boolean; data: Ticket }>(`/api/tickets/${ticketId}/worklogs`, {
            method: 'POST',
            body: { stageKey, description: notes },
          });
        }

        this.tickets = this.tickets.map(t => t.id === res.data.id ? res.data : t);
        if (this.selectedTicket?.id === res.data.id) {
          this.selectedTicket = res.data;
        }
      } catch (e) {
        console.error('Failed to save worklog note:', e);
      }
    },

    async runTicketAction(ticketId: string, action: TicketAction, { notes, files, delegation, solution }: TicketActionOptions = {}) {
      if (!this.currentUser) return;
      const ticket = this.selectedTicket?.id === ticketId ? this.selectedTicket : this.tickets.find(t => t.id === ticketId);
      const fromPhase = ticket?.phase?.id;
      if (!fromPhase) throw new Error('Fase tiket belum tersedia; muat ulang tiket.');

      try {
        let res: { success: boolean; data: Ticket };

        if (files && files.length > 0) {
          const fd = new FormData();
          fd.append('action', action);
          fd.append('from_phase', fromPhase);
          if (notes) fd.append('notes', notes);
          if (delegation) fd.append('delegation', JSON.stringify(delegation));
          if (solution) fd.append('solution', JSON.stringify(solution));
          for (const pf of files) {
            fd.append('files', pf.file);
          }
          res = await apiFetch<{ success: boolean; data: Ticket }>(`/api/tickets/${ticketId}/stages/complete`, {
            method: 'POST',
            body: fd,
          });
        } else {
          res = await apiFetch<{ success: boolean; data: Ticket }>(`/api/tickets/${ticketId}/stages/complete`, {
            method: 'POST',
            body: { action, from_phase: fromPhase, notes, delegation, solution },
          });
        }

        this.tickets = this.tickets.map(t => t.id === res.data.id ? res.data : t);
        if (this.selectedTicket?.id === res.data.id) {
          this.selectedTicket = res.data;
        }
      } catch (e) {
        console.error('Failed to run ticket action:', e);
        throw e;
      }
      await this.loadAllowedActions(ticketId);
    },

    async addCustomWorklog(ticketId: string, wlData: { date: string; start_at: string; finish_at: string; duration_minutes: number; description: string; stageKey: string; worker_id?: string; worker_name?: string }) {
      if (!this.currentUser) throw new Error('Sesi berakhir. Silakan masuk kembali.');
      try {
        const res = await apiFetch<{ success: boolean; data: Ticket }>(`/api/tickets/${ticketId}/worklogs/custom`, {
          method: 'POST',
          body: wlData,
        });
        this.tickets = this.tickets.map(t => t.id === res.data.id ? res.data : t);
        if (this.selectedTicket?.id === res.data.id) {
          this.selectedTicket = res.data;
        }
      } catch (e) {
        console.error('Failed to add custom worklog:', e);
        throw e;
      }
    },

    async reloadCategories() {
      this.categories = (await apiFetch<{ data: CategoryItem[] }>('/api/categories')).data;
    },
    async saveLayanan(cat: CategoryItem, creating = false) {
      const res = await apiFetch<{ data: CategoryItem }>(creating ? '/api/categories' : `/api/categories/${cat.id}`, { method: creating ? 'POST' : 'PUT', body: cat });
      await this.reloadCategories();
      return res.data;
    },
    async saveLayananPhases(id: string, phases: import('~/types').CategoryPhaseDraft[]) {
      await apiFetch(`/api/categories/${id}/phases`, { method: 'PUT', body: phases });
      await this.reloadCategories();
    },
    async addProjectKendala(sub: ProjectKendalaItem) {
      try {
        const res = await apiFetch<{ success: boolean; data: ProjectKendalaItem }>('/api/project-kendala', { method: 'POST', body: sub });
        this.projectKendala = [...this.projectKendala, res.data];
      } catch (e) {
        console.error('Failed to add project/kendala:', e);
        throw e;
      }
    },

    async updateProjectKendala(sub: ProjectKendalaItem) {
      try {
        const res = await apiFetch<{ success: boolean; data: ProjectKendalaItem }>(`/api/project-kendala/${sub.id}`, { method: 'PUT', body: sub });
        this.projectKendala = this.projectKendala.map(s => s.id === sub.id ? res.data : s);
      } catch (e) {
        console.error('Failed to update project/kendala:', e);
        throw e;
      }
    },

    async deleteProjectKendala(subId: string) {
      try {
        await apiFetch(`/api/project-kendala/${subId}`, { method: 'DELETE' });
        this.projectKendala = this.projectKendala.filter(s => s.id !== subId);
        this.submodules = this.submodules.filter(m => m.project_kendala_id !== subId);
      } catch (e) {
        console.error('Failed to delete project/kendala:', e);
      }
    },

    async addSubmodule(mod: SubmoduleItem) {
      try {
        const res = await apiFetch<{ success: boolean; data: SubmoduleItem }>('/api/submodules', { method: 'POST', body: mod });
        this.submodules = [...this.submodules, res.data];
      } catch (e) {
        console.error('Failed to add submodule:', e);
        throw e;
      }
    },

    async updateSubmodule(mod: SubmoduleItem) {
      try {
        const res = await apiFetch<{ success: boolean; data: SubmoduleItem }>(`/api/submodules/${mod.id}`, { method: 'PUT', body: mod });
        this.submodules = this.submodules.map(m => m.id === mod.id ? res.data : m);
      } catch (e) {
        console.error('Failed to update submodule:', e);
        throw e;
      }
    },

    async deleteSubmodule(modId: string) {
      try {
        await apiFetch(`/api/submodules/${modId}`, { method: 'DELETE' });
        this.submodules = this.submodules.filter(m => m.id !== modId);
      } catch (e) {
        console.error('Failed to delete submodule:', e);
      }
    },

    async addUser(user: AppUser) {
      try {
        const res = await apiFetch<{ success: boolean; data: AppUser }>('/api/users', { method: 'POST', body: user });
        this.allUsers = [...this.allUsers, res.data];
      } catch (e) {
        console.error('Failed to add user:', e);
        throw e;
      }
    },

    async updateUser(id: string, user: Partial<AppUser>) {
      try {
        const res = await apiFetch<{ success: boolean; data: AppUser }>(`/api/users/${id}`, { method: 'PUT', body: user });
        this.allUsers = this.allUsers.map(u => u.id === id ? res.data : u);
      } catch (e) {
        console.error('Failed to update user:', e);
        throw e;
      }
    },

    async addCompany(company: CompanyItem) {
      try {
        const res = await apiFetch<{ success: boolean; data: CompanyItem }>('/api/companies', { method: 'POST', body: company });
        this.companies = [...this.companies, res.data];
      } catch (e) {
        console.error('Failed to add company:', e);
        throw e;
      }
    },

    async updateCompany(company: CompanyItem) {
      try {
        const res = await apiFetch<{ success: boolean; data: CompanyItem }>(`/api/companies/${company.id}`, { method: 'PUT', body: company });
        this.companies = this.companies.map(c => c.id === company.id ? res.data : c);
      } catch (e) {
        console.error('Failed to update company:', e);
        throw e;
      }
    },

    async deleteCompany(companyId: string) {
      try {
        await apiFetch(`/api/companies/${companyId}`, { method: 'DELETE' });
        this.companies = this.companies.filter(c => c.id !== companyId);
        const removedDivisionIds = this.divisions.filter(d => d.company_id === companyId).map(d => d.id);
        this.divisions = this.divisions.filter(d => d.company_id !== companyId);
        this.allUsers = this.allUsers.map(u =>
          u.companyId === companyId || (u.divisionId && removedDivisionIds.includes(u.divisionId))
            ? { ...u, companyId: null, divisionId: null, companyName: null, divisionName: null }
            : u
        );
      } catch (e) {
        console.error('Failed to delete company:', e);
        throw e;
      }
    },

    async addDivision(division: DivisionItem) {
      try {
        const res = await apiFetch<{ success: boolean; data: DivisionItem }>('/api/divisions', { method: 'POST', body: division });
        this.divisions = [...this.divisions, res.data];
      } catch (e) {
        console.error('Failed to add division:', e);
        throw e;
      }
    },

    async updateDivision(division: DivisionItem) {
      try {
        const res = await apiFetch<{ success: boolean; data: DivisionItem }>(`/api/divisions/${division.id}`, { method: 'PUT', body: division });
        this.divisions = this.divisions.map(d => d.id === division.id ? res.data : d);
      } catch (e) {
        console.error('Failed to update division:', e);
        throw e;
      }
    },

    async deleteDivision(divisionId: string) {
      try {
        await apiFetch(`/api/divisions/${divisionId}`, { method: 'DELETE' });
        this.divisions = this.divisions.filter(d => d.id !== divisionId);
        this.allUsers = this.allUsers.map(u =>
          u.divisionId === divisionId
            ? { ...u, divisionId: null, divisionName: null }
            : u
        );
      } catch (e) {
        console.error('Failed to delete division:', e);
        throw e;
      }
    },

    async refreshTicket(ticketId: string) {
      try {
        const res = await apiFetch<{ success: boolean; data: Ticket }>(`/api/tickets/${ticketId}`);
        this.tickets = this.tickets.map(t => t.id === res.data.id ? res.data : t);
        if (this.selectedTicket?.id === res.data.id) {
          this.selectedTicket = res.data;
        }
        await this.loadAllowedActions(ticketId);
      } catch (e) {
        console.error(`Failed to refresh ticket ${ticketId}:`, e);
      }
    }
  }
});
