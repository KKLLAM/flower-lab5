-- SQL Server 2019+. Откройте весь файл в SSMS. Смените значение @AppPassword.
USE master;
GO
IF DB_ID(N'FlowerLab4') IS NULL EXEC(N'CREATE DATABASE FlowerLab4');
GO
USE FlowerLab4;
GO
-- Не выполняйте отдельные выделенные строки: нужен весь файл.
IF DB_NAME() <> N'FlowerLab4' THROW 51000, 'Wrong database: expected FlowerLab4', 1;
SET XACT_ABORT ON;
DECLARE @AppPassword nvarchar(128)=N'REPLACE_ME';
IF SUSER_ID(N'flower_lab4_app') IS NULL AND (@AppPassword=N'REPLACE_ME' OR LEN(@AppPassword)<16)
 THROW 51001, 'Set an application SQL password of at least 16 characters', 1;
BEGIN TRY
 BEGIN TRAN;
 IF SCHEMA_ID(N'shop') IS NULL EXEC(N'CREATE SCHEMA shop AUTHORIZATION dbo');
 -- Компилируем создание таблиц только после создания схемы.
 EXEC sys.sp_executesql N'
IF OBJECT_ID(''shop.users'',''U'') IS NULL CREATE TABLE shop.users (
 id uniqueidentifier PRIMARY KEY DEFAULT NEWID(), email nvarchar(254) NOT NULL UNIQUE,
 password_hash varchar(60) NOT NULL, full_name nvarchar(200) NOT NULL, phone varchar(13) NOT NULL,
 role varchar(10) NOT NULL CHECK(role IN (''CLIENT'',''FLORIST'',''ADMIN'')), is_verified bit NOT NULL DEFAULT 0
);
IF OBJECT_ID(''shop.email_verifications'',''U'') IS NULL CREATE TABLE shop.email_verifications (
 user_id uniqueidentifier PRIMARY KEY REFERENCES shop.users(id), code_hash varchar(64) NOT NULL,
 expires_at datetime2(3) NOT NULL, attempts int NOT NULL DEFAULT 0, is_used bit NOT NULL DEFAULT 0
);
IF OBJECT_ID(''shop.refresh_tokens'',''U'') IS NULL CREATE TABLE shop.refresh_tokens (
 token_hash varchar(64) PRIMARY KEY, user_id uniqueidentifier NOT NULL REFERENCES shop.users(id), expires_at datetime2(3) NOT NULL
);
IF OBJECT_ID(''shop.flowers'',''U'') IS NULL CREATE TABLE shop.flowers (
 id uniqueidentifier PRIMARY KEY DEFAULT NEWID(), name nvarchar(150) NOT NULL UNIQUE
);
IF OBJECT_ID(''shop.products'',''U'') IS NULL CREATE TABLE shop.products (
 id uniqueidentifier PRIMARY KEY DEFAULT NEWID(), name nvarchar(150) NOT NULL UNIQUE,
 description nvarchar(1000) NOT NULL, assembly_cents int NOT NULL CHECK(assembly_cents>=0), is_active bit NOT NULL DEFAULT 1
);
IF OBJECT_ID(''shop.flower_batches'',''U'') IS NULL CREATE TABLE shop.flower_batches (
 id uniqueidentifier PRIMARY KEY DEFAULT NEWID(), flower_id uniqueidentifier NOT NULL REFERENCES shop.flowers(id),
 unit_cents int NOT NULL CHECK(unit_cents>0), qty_available int NOT NULL CHECK(qty_available>=0),
 qty_reserved int NOT NULL DEFAULT 0 CHECK(qty_reserved>=0), expires_at datetime2(3) NOT NULL
);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(''shop.flower_batches'') AND name=''batches_fefo'')
 CREATE INDEX batches_fefo ON shop.flower_batches(flower_id,expires_at,id);
IF OBJECT_ID(''shop.product_compositions'',''U'') IS NULL CREATE TABLE shop.product_compositions (
 product_id uniqueidentifier NOT NULL REFERENCES shop.products(id), flower_id uniqueidentifier NOT NULL REFERENCES shop.flowers(id),
 stem_count int NOT NULL CHECK(stem_count>0), PRIMARY KEY(product_id,flower_id)
);
IF OBJECT_ID(''shop.promo_codes'',''U'') IS NULL CREATE TABLE shop.promo_codes (
 id uniqueidentifier PRIMARY KEY DEFAULT NEWID(), code varchar(32) NOT NULL UNIQUE,
 discount_pct int NOT NULL CHECK(discount_pct BETWEEN 1 AND 100), valid_until datetime2(3) NOT NULL,
 max_uses int NOT NULL CHECK(max_uses>0), used_count int NOT NULL DEFAULT 0,
 CONSTRAINT CK_promo_codes_usage CHECK (used_count >= 0 AND used_count <= max_uses)
);
IF OBJECT_ID(''shop.orders'',''U'') IS NULL CREATE TABLE shop.orders (
 id uniqueidentifier PRIMARY KEY DEFAULT NEWID(), user_id uniqueidentifier NOT NULL REFERENCES shop.users(id),
 promo_id uniqueidentifier REFERENCES shop.promo_codes(id),
 status varchar(16) NOT NULL DEFAULT ''NEW'' CHECK(status IN (''NEW'',''PAID'',''IN_ASSEMBLY'',''READY'',''DELIVERED'')),
 delivery_type varchar(8) NOT NULL CHECK(delivery_type IN (''PICKUP'',''COURIER'')), address nvarchar(300),
 total_cents bigint NOT NULL CHECK(total_cents>=0), florist_comment nvarchar(500),
 created_at datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
 CHECK((delivery_type=''COURIER'' AND address IS NOT NULL) OR (delivery_type=''PICKUP'' AND address IS NULL))
);
IF OBJECT_ID(''shop.order_items'',''U'') IS NULL CREATE TABLE shop.order_items (
 id uniqueidentifier PRIMARY KEY DEFAULT NEWID(),order_id uniqueidentifier NOT NULL REFERENCES shop.orders(id),
 product_id uniqueidentifier NOT NULL REFERENCES shop.products(id),qty int NOT NULL CHECK(qty>0),
 line_cents bigint NOT NULL CHECK(line_cents>=0),greeting_card nvarchar(300)
);
IF OBJECT_ID(''shop.order_allocations'',''U'') IS NULL CREATE TABLE shop.order_allocations (
 item_id uniqueidentifier NOT NULL REFERENCES shop.order_items(id), batch_id uniqueidentifier NOT NULL REFERENCES shop.flower_batches(id),
 stems int NOT NULL CHECK(stems>0), discounted_unit_cents int NOT NULL CHECK(discounted_unit_cents>=0), PRIMARY KEY(item_id,batch_id)
);
';
 EXEC sys.sp_executesql N'
IF NOT EXISTS(SELECT 1 FROM sys.extended_properties WHERE class=3 AND major_id=SCHEMA_ID(''shop'') AND name=N''FlowerSeedV1'')
BEGIN
 INSERT shop.users(email,password_hash,full_name,phone,role,is_verified) VALUES
 (''admin@flowers.example'',''$2b$12$xPjE3vWHhMSbwvSFhVfFLOKw9hkU73oXaJV35iElNBGWr6vfNEi6K'',N''Демо-администратор'',''+375291234561'',''ADMIN'',1),
 (''florist@flowers.example'',''$2b$12$71oVeC/AU8VOu3dp3a9YhuIk9rTj/ZUt.uFKsb4Ejs/S97LuEyeMC'',N''Демо-флорист'',''+375291234562'',''FLORIST'',1),
 (''client@flowers.example'',''$2b$12$zwsS9C1i4UTthxBML7jZcu0ZM1nRAFHujyHHl/ajdWwZTCzPzCPxq'',N''Демо-покупатель'',''+375291234563'',''CLIENT'',1);
 DECLARE @rose uniqueidentifier=''11111111-1111-4111-8111-111111111101'';
 DECLARE @bouquet uniqueidentifier=''22222222-2222-4222-8222-222222222201'';
 INSERT shop.flowers(id,name) VALUES(@rose,N''Роза Охара'');
 INSERT shop.products(id,name,description,assembly_cents) VALUES(@bouquet,N''Нежность утра'',N''Букет из 15 роз'',1500);
 INSERT shop.product_compositions VALUES(@bouquet,@rose,15);
 INSERT shop.flower_batches(flower_id,unit_cents,qty_available,expires_at) VALUES
 (@rose,750,15,DATEADD(hour,36,SYSUTCDATETIME())),(@rose,750,45,DATEADD(hour,96,SYSUTCDATETIME()));
 INSERT shop.promo_codes(code,discount_pct,valid_until,max_uses) VALUES(''SPRING10'',10,DATEADD(day,365,SYSUTCDATETIME()),100);
 EXEC sys.sp_addextendedproperty @name=N''FlowerSeedV1'',@value=1,@level0type=N''SCHEMA'',@level0name=N''shop'';
END;
';
 COMMIT;
END TRY
BEGIN CATCH
 IF @@TRANCOUNT>0 ROLLBACK;
 THROW;
END CATCH;

IF SUSER_ID(N'flower_lab4_app') IS NULL
BEGIN
 IF @AppPassword=N'REPLACE_ME' OR LEN(@AppPassword)<16 THROW 51001,'Set an application SQL password of at least 16 characters',1;
 DECLARE @command nvarchar(max)=N'CREATE LOGIN flower_lab4_app WITH PASSWORD='+QUOTENAME(@AppPassword,CHAR(39))+N', CHECK_POLICY=ON, DEFAULT_DATABASE=FlowerLab4;';
 EXEC(@command);
END;
IF USER_ID(N'flower_lab4_app') IS NULL CREATE USER flower_lab4_app FOR LOGIN flower_lab4_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON SCHEMA::shop TO flower_lab4_app;
SELECT DB_NAME() AS database_name, COUNT(*) AS shop_tables FROM sys.tables WHERE schema_id=SCHEMA_ID('shop');
EXEC sys.sp_executesql N'SELECT id,name FROM shop.products';
GO
