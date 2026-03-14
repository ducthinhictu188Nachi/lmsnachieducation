import { dataProvider } from '../provider';
import { seedData } from '../providers/mockProvider';

export async function initialSyncToGAS() {
  const data = seedData();
  const tables = Object.keys(data);
  
  console.log('Starting initial sync to Google Sheets...');
  
  for (const table of tables) {
    const records = (data as any)[table];
    if (Array.isArray(records) && records.length > 0) {
      console.log(`Syncing table: ${table} (${records.length} records)`);
      // We use the sync_table action if available in GAS
      // Since gasProvider is now the active dataProvider, we need to call the GAS URL directly
      // but gasProvider doesn't expose the raw callGAS.
      // For simplicity, we'll just use the create method for each record if sync_table isn't exposed.
      // However, I implemented sync_table in the GAS script.
      
      // Let's just use the dataProvider.create for each to be safe and simple, 
      // though sync_table would be faster.
      for (const record of records) {
        try {
          await dataProvider.create(table, record);
        } catch (e) {
          console.error(`Failed to sync record in ${table}:`, e);
        }
      }
    }
  }
  
  console.log('Initial sync completed!');
}
