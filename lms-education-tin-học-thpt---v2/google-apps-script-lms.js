/**
 * LMS Quản lí học tập - Google Apps Script Backend
 * Hỗ trợ đồng bộ dữ liệu giữa Web App và Google Sheets
 */

const SPREADSHEET_ID = SpreadsheetApp.getActiveSpreadsheet().getId();

// Cấu hình các bảng và tiêu đề cột tương ứng
const SCHEMA = {
  'users': ['id', 'username', 'password', 'fullName', 'role', 'classId', 'dob'],
  'classes': ['id', 'name', 'grade', 'teacherId', 'teacherName', 'academicYear'],
  'subjects': ['id', 'name', 'description'],
  'topics': ['id', 'subjectId', 'name', 'order'],
  'lessons': ['id', 'topicId', 'title', 'content', 'videoUrl', 'order', 'status', 'grade', 'interactiveContent'],
  'assignments': ['id', 'lessonId', 'title', 'description', 'dueDate'],
  'tests': ['id', 'title', 'topicId', 'durationMinutes', 'startTime', 'endTime', 'questions', 'assignedTo', 'createdAt'],
  'submissions': ['id', 'assignmentId', 'testId', 'studentId', 'content', 'submittedAt', 'score', 'feedback'],
  'progresses': ['id', 'studentId', 'lessonId', 'completed', 'completedAt'],
  'announcements': ['id', 'target', 'title', 'content', 'createdAt', 'authorId'],
  'bank_questions': ['id', 'subjectId', 'topicId', 'type', 'difficulty', 'content', 'options', 'correctAnswer', 'points', 'createdAt']
};

/**
 * Xử lý yêu cầu POST từ Web App
 */
function doPost(e) {
  const result = { ok: false, data: null, error: null };
  
  try {
    const postData = JSON.parse(e.postData.contents);
    const action = postData.action;
    const payload = postData.payload;
    
    if (payload && payload.table && !SCHEMA[payload.table]) {
      // Tự động tạo schema cơ bản nếu bảng chưa có trong định nghĩa
      if (payload.record) {
        SCHEMA[payload.table] = Object.keys(payload.record);
      } else if (payload.data && payload.data.length > 0) {
        SCHEMA[payload.table] = Object.keys(payload.data[0]);
      } else {
        throw new Error('Bảng không xác định: ' + payload.table);
      }
    }
    
    switch (action) {
      case 'fetch_all':
        result.data = fetchAllData();
        result.ok = true;
        break;
        
      case 'sync_table':
        if (!payload.table || !payload.data) throw new Error('Thiếu thông tin bảng hoặc dữ liệu');
        result.data = syncTable(payload.table, payload.data);
        result.ok = true;
        break;
        
      case 'upsert_record':
        if (!payload.table || !payload.record) throw new Error('Thiếu thông tin bản ghi');
        result.data = upsertRecord(payload.table, payload.record);
        result.ok = true;
        break;

      case 'delete_record':
        if (!payload.table || !payload.id) throw new Error('Thiếu ID bản ghi cần xóa');
        result.data = deleteRecord(payload.table, payload.id);
        result.ok = true;
        break;
        
      default:
        throw new Error('Hành động không hợp lệ: ' + action);
    }
  } catch (err) {
    result.ok = false;
    result.error = err.message;
  }
  
  return ContentService.createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Lấy toàn bộ dữ liệu từ tất cả các sheet
 */
function fetchAllData() {
  const allData = {};
  Object.keys(SCHEMA).forEach(tableName => {
    allData[tableName] = fetchTableData(tableName);
  });
  return allData;
}

/**
 * Lấy dữ liệu từ một sheet cụ thể
 */
function fetchTableData(tableName) {
  const sheet = getOrCreateSheet(tableName);
  const headers = SCHEMA[tableName];
  if (!headers) return []; // Trả về mảng trống nếu không có định nghĩa bảng
  
  const values = sheet.getDataRange().getValues();
  
  if (values.length <= 1) return []; // Chỉ có header hoặc trống
  
  const dataHeaders = values[0];
  const rows = values.slice(1);
  
  return rows.map(row => {
    const obj = {};
    headers.forEach(header => {
      const colIdx = dataHeaders.indexOf(header);
      if (colIdx !== -1) {
        let val = row[colIdx];
        // Xử lý JSON string cho các trường đặc biệt
        if (['questions', 'assignedTo', 'content', 'interactiveContent', 'options', 'subQuestions'].includes(header) && typeof val === 'string' && (val.startsWith('{') || val.startsWith('['))) {
          try { val = JSON.parse(val); } catch(e) {}
        }
        obj[header] = val;
      }
    });
    return obj;
  });
}

/**
 * Đồng bộ toàn bộ một bảng (Ghi đè hoặc cập nhật)
 */
function syncTable(tableName, dataList) {
  const sheet = getOrCreateSheet(tableName);
  const headers = SCHEMA[tableName];
  if (!headers) throw new Error('Không tìm thấy định nghĩa cột cho bảng: ' + tableName);
  
  // Xóa dữ liệu cũ (giữ lại header)
  if (sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).clearContent();
  }
  
  if (dataList.length === 0) return [];
  
  const rows = dataList.map(item => {
    return headers.map(header => {
      let val = item[header];
      if (typeof val === 'object' && val !== null) {
        val = JSON.stringify(val);
      }
      return val === undefined ? '' : val;
    });
  });
  
  sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  return dataList;
}

/**
 * Thêm hoặc cập nhật một bản ghi duy nhất
 */
function upsertRecord(tableName, record) {
  const sheet = getOrCreateSheet(tableName);
  const headers = SCHEMA[tableName];
  if (!headers) throw new Error('Không tìm thấy định nghĩa cột cho bảng: ' + tableName);
  
  const id = record.id;
  if (!id) throw new Error('Bản ghi phải có trường id');
  
  const data = sheet.getDataRange().getValues();
  const idColIdx = headers.indexOf('id');
  if (idColIdx === -1) throw new Error('Không tìm thấy cột id trong định nghĩa bảng: ' + tableName);
  
  let rowIndex = -1;
  for (let i = 1; i < data.length; i++) {
    if (data[i][idColIdx] == id) {
      rowIndex = i + 1;
      break;
    }
  }
  
  const rowData = headers.map(header => {
    let val = record[header];
    if (typeof val === 'object' && val !== null) {
      val = JSON.stringify(val);
    }
    return val === undefined ? '' : val;
  });
  
  if (rowIndex !== -1) {
    sheet.getRange(rowIndex, 1, 1, headers.length).setValues([rowData]);
  } else {
    sheet.appendRow(rowData);
  }
  
  return record;
}

/**
 * Xóa một bản ghi theo ID
 */
function deleteRecord(tableName, id) {
  const sheet = getOrCreateSheet(tableName);
  const headers = SCHEMA[tableName];
  const data = sheet.getDataRange().getValues();
  const idColIdx = headers.indexOf('id');
  
  for (let i = 1; i < data.length; i++) {
    if (data[i][idColIdx] == id) {
      sheet.deleteRow(i + 1);
      return { id: id, deleted: true };
    }
  }
  return { id: id, deleted: false };
}

/**
 * Lấy sheet theo tên, nếu chưa có thì tạo mới với header
 */
/**
 * Lấy sheet theo tên, nếu chưa có thì tạo mới với header
 */
function getOrCreateSheet(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    const headers = SCHEMA[name];
    if (headers) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
    }
  } else {
    // Đảm bảo header khớp với SCHEMA nếu có thay đổi
    const headers = SCHEMA[name];
    if (headers && sheet.getLastColumn() < headers.length) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    }
  }
  return sheet;
}

/**
 * Xử lý yêu cầu GET (Để kiểm tra Web App có hoạt động không)
 */
function doGet() {
  return ContentService.createTextOutput("LMS Backend is running. Please use POST for data synchronization.")
    .setMimeType(ContentService.MimeType.TEXT);
}
