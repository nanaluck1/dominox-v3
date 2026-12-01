// Riwayat aktivitas (audit log)
export async function audit(db, { user_id = null, tournament_id = null, action, entity = null, entity_id = null, data = null }) {
  try {
    await db.prepare(
      'INSERT INTO audit_log (user_id, tournament_id, action, entity, entity_id, data_json) VALUES (?, ?, ?, ?, ?, ?)'
    ).bind(user_id, tournament_id, action, entity, entity_id, data ? JSON.stringify(data) : null).run();
  } catch (e) {
    console.error('[DominoX] audit gagal', e);
  }
}
