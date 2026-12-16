terraform {
  # Pinned exactly, in CI and locally: CI installs what this says. HashiCorp's
  # December 2026 incident bulletin (HCSEC-2026-64) advises pausing automatic
  # upgrades. Providers are pinned by hash in .terraform.lock.hcl and the
  # actions by commit SHA. Bump deliberately, in a pull request.
  required_version = "1.17.3"

  required_providers {
    azuread = {
      source  = "hashicorp/azuread"
      version = "~> 3.0"
    }

    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 5.0"
    }
  }

  # State lives in Azure blob storage (SYS-742), created by tf-azure-bootstrap.
  # Entra only: no keys. Locally this uses your az login (the separate admin
  # account, which is the only one with access to state); in CI, GitHub OIDC
  # (ARM_USE_OIDC and ARM_CLIENT_ID are set by the workflow).
  backend "azurerm" {
    resource_group_name  = "RG-TFSTATE"
    storage_account_name = "tfstatetoastboy"
    container_name       = "tfstate-next-www-toastboy"
    key                  = "next-www-toastboy.tfstate"
    use_azuread_auth     = true
  }
}

provider "azuread" {
  tenant_id     = var.azure_tenant_id
  client_id     = var.azure_client_id
  client_secret = var.azure_client_secret

  # The workflow sets ARM_USE_OIDC for the state backend. These providers
  # authenticate with the service principal secret above, so say so explicitly
  # rather than let the environment variable change how they sign in.
  use_oidc = false
  use_cli  = false
}

provider "azurerm" {
  tenant_id       = var.azure_tenant_id
  subscription_id = var.azure_subscription_id
  client_id       = var.azure_client_id
  client_secret   = var.azure_client_secret
  use_oidc        = false
  use_cli         = false

  features {}
}
