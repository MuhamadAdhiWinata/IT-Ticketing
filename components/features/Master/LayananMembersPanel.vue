<template>
  <section class="space-y-3 border-t border-border pt-5 min-w-0">
    <h4 class="font-bold">Anggota layanan</h4>
    <p class="text-muted-foreground">Admin layanan dapat mengakui tiket layanan ini. PM tetap admin semua layanan.</p>
    <p v-if="loading" role="status">Memuat anggota...</p>
    <p v-if="error" role="alert" class="text-red-700 dark:text-red-300 break-words">{{ error }}</p>
    <form v-if="loaded" class="space-y-3" @submit.prevent="save">
      <p v-if="!eligible.length">Belum ada pengguna dengan akses IT.</p>
      <p v-else-if="!members.length" class="text-muted-foreground">Belum ada anggota. Pilih pengguna IT di bawah.</p>
      <fieldset :disabled="saving" class="min-w-0 divide-y divide-border">
        <div v-for="user in eligible" :key="user.id" class="flex flex-wrap justify-between gap-x-5 py-1">
          <label class="flex min-h-11 items-center gap-2 break-words min-w-0"><input type="checkbox" :checked="!!member(user.id)" @change="toggle(user.id)" />{{ user.name }}</label>
          <label v-if="member(user.id)" class="flex min-h-11 items-center gap-2"><input v-model="member(user.id)!.is_admin" type="checkbox" /> Admin layanan</label>
        </div>
      </fieldset>
      <button :disabled="saving" class="rounded-lg bg-primary text-primary-foreground px-4">{{ saving ? 'Menyimpan...' : 'Simpan Anggota' }}</button>
    </form>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { LayananMember } from '~/types';
import { apiFetch } from '~/services/api';
import { useAppStore } from '~/stores/app';
import { useToast } from '~/composables/useToast';
import { isITRole } from '~/utils/roles';
const props = defineProps<{ categoryId: string }>();
const store = useAppStore();
const { toast } = useToast();
const members = ref<LayananMember[]>([]);
const eligible = computed(() => store.allUsers.filter(u => isITRole(u.role) || members.value.some(m => m.user_id === u.id)));
const loading = ref(true);
const loaded = ref(false);
const saving = ref(false);
const error = ref('');
const member = (id: string) => members.value.find(m => m.user_id === id);
function toggle(id: string) {
  const index = members.value.findIndex(m => m.user_id === id);
  if (index >= 0) members.value.splice(index, 1);
  else members.value.push({ user_id: id, is_admin: false });
}
async function save() {
  saving.value = true; error.value = '';
  try {
    members.value = (await apiFetch<{ data: LayananMember[] }>(`/api/categories/${props.categoryId}/members`, { method: 'PUT', body: members.value })).data;
    toast('Anggota layanan tersimpan.', 'success');
  } catch (e: any) { error.value = e?.data?.statusMessage || e.message || 'Gagal menyimpan anggota.'; }
  finally { saving.value = false; }
}
onMounted(async () => {
  try { members.value = (await apiFetch<{ data: LayananMember[] }>(`/api/categories/${props.categoryId}/members`)).data; loaded.value = true; }
  catch (e: any) { error.value = e?.data?.statusMessage || e.message || 'Gagal memuat anggota.'; }
  finally { loading.value = false; }
});
</script>
