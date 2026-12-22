<script lang="ts">
  import { page } from '$app/state';
</script>

<main style="margin:0;padding:48px;height:auto">
  <h1>대시보드를 표시할 수 없습니다</h1>
  <p class="info">{page.status} · {page.error?.message}</p>
</main>
